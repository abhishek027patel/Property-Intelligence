#!/bin/sh
# Creates one database and one login per business area (ADR-005, SSOT 51) on a PostgreSQL server, and one per
# audience's Keycloak (pi_keycloak_customers, pi_keycloak_staff, pi_keycloak_partners; set IDENTITY_DATABASES="" to skip them).
# Each login owns only its database and no one else may connect to it, so a leaked or misused credential reaches
# one area's data, not all of it.
#
# Two ways to run it:
#   - In Docker's postgres image, from /docker-entrypoint-initdb.d (docker compose does this on a fresh volume).
#   - Against a managed server, as an admin:  PGHOST=… PGUSER=… PGPASSWORD=… PI_DB_PASSWORD_PROPERTY=… sh create-databases.sh
#
# Passwords: PI_DB_PASSWORD_<AREA> for each area, or PI_DB_PASSWORD for all of them (local only).
# Databases are named pi_<area>, logins pi_<area>. Running it again changes nothing that already exists, except passwords.
set -eu
areas="platform property passport inspection operations reports evidence documents privacy partners design catalog ${IDENTITY_DATABASES-keycloak_customers keycloak_staff keycloak_partners}"
db_admin="${POSTGRES_DB:-postgres}"

for area in $areas; do
  upper=$(echo "$area" | tr '[:lower:]' '[:upper:]')
  password=$(eval "printf '%s' \"\${PI_DB_PASSWORD_${upper}:-\${PI_DB_PASSWORD:-}}\"")
  if [ -z "$password" ]; then
    echo "Set PI_DB_PASSWORD_${upper} (or PI_DB_PASSWORD for local use)." >&2
    exit 1
  fi
  psql -v ON_ERROR_STOP=1 --dbname "$db_admin" -v role="pi_${area}" -v pw="$password" <<'SQL'
select format('create role %I login', :'role') where not exists (select from pg_roles where rolname = :'role') \gexec
select format('alter role %I with login password %L', :'role', :'pw') \gexec
select format('create database %I owner %I', :'role', :'role') where not exists (select from pg_database where datname = :'role') \gexec
select format('revoke all on database %I from public', :'role') \gexec
select format('grant all on database %I to %I', :'role', :'role') \gexec
SQL
  echo "pi_${area}: database and login ready"
done
