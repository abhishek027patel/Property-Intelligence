#!/bin/sh
# Restores one area's pg_dump custom-format backup into an EMPTY database, then checks it (docs/operations/backups.md).
#   devops/backup/restore.sh <area>.dump <target database URL>
# Each business area has its own database and its own file (ADR-005): restore each one into its own new database.
# Never point it at the live database: restore next to it, check, then switch the API's DATABASE_URL.
set -eu
dump="${1:?usage: restore.sh <file.dump> <target database URL>}"
target="${2:?usage: restore.sh <file.dump> <target database URL>}"

# The nightly job writes one file per business area and a SHA256SUMS list next to them (ADR-005).
sums="$(dirname "$dump")/SHA256SUMS"
if [ -f "$sums" ]; then
  echo "Checking the file's checksum"
  (cd "$(dirname "$dump")" && grep " ./$(basename "$dump")\$" SHA256SUMS | sha256sum -c -)
elif [ -f "$dump.sha256" ]; then
  echo "Checking the file's checksum"
  (cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256")
fi

existing="$(psql "$target" -Atc "select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')")"
if [ "$existing" != "0" ]; then
  echo "The target database is not empty ($existing tables). Restore into a new, empty database." >&2
  exit 1
fi

echo "Restoring $(basename "$dump")"
pg_restore --no-owner --no-privileges --exit-on-error --jobs=4 --dbname="$target" "$dump"

echo "Rows per table after the restore:"
psql "$target" -v ON_ERROR_STOP=1 -f "$(dirname "$0")/row-counts.sql"
