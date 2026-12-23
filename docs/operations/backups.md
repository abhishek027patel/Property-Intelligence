# Backups and restore

Written 16 Dec 2026 as part of the enterprise-readiness work. The targets are in `docs/operations/slo.md`: a restore point within 5 minutes (RPO) with point-in-time recovery, and the service back within 4 hours (RTO).

## What protects the data

| Layer | What it covers | Where |
| --- | --- | --- |
| 1. Point-in-time recovery (PITR) of the managed database | Any moment in the last 7 to 35 days, to within minutes: bad deploys, mistaken deletes, corruption | The cloud database's settings (below) |
| 2. Nightly logical backup | A full, portable copy each night, kept 35 days, outside the database provider | `devops/kubernetes/overlays/production/backup.yaml` |
| 3. Weekly restore rehearsal | Proves the backups can be restored and the API runs on them | `.github/workflows/backup-restore.yml` |
| Uploaded files (documents, photos) | Kept in object storage, not in the database | Turn on bucket versioning and a lifecycle rule |

### 1. Point-in-time recovery (set up once)

Use a managed PostgreSQL 16 with PITR switched on and the longest retention you can afford (at least 7 days; 35 recommended):

- **AWS RDS / Aurora:** automated backups on, retention 35 days. Restore with "Restore to point in time", which creates a new instance.
- **Google Cloud SQL:** automated backups plus point-in-time recovery (write-ahead log retention 7 days).
- **Azure Database for PostgreSQL:** backup retention 35 days; geo-redundant backup if the region matters.
- **Self-hosted (not recommended):** WAL archiving to object storage with WAL-G or pgBackRest, and a base backup each night.

PITR always restores into a new database. Never restore over the live one.

### 2. Nightly backup

The `postgres-backup` CronJob runs at 03:00 India time:

1. It takes a consistent `pg_dump` in custom format of every business area's database and each audience's Keycloak database (ADR-005: twelve business areas and three Keycloak databases, one file each). It fails if an area's URL is missing.
2. It checks that each file can be read back.
3. It uploads the run's folder, with a `SHA256SUMS` list, to `BACKUP_BUCKET/daily/<time>/`.

The secret it needs is described at the top of the manifest. Use credentials that can only write to the backup bucket.

On the bucket:
- Turn on versioning and default encryption.
- Add a lifecycle rule that deletes objects in `daily/` after 35 days.
- Ideally use object lock (compliance mode), so backups cannot be deleted early.

The `BackupMissing` alert (`devops/observability/alerts.yaml`) fires if no run has succeeded for 26 hours.

### 3. Restore rehearsal

The workflow runs every Monday, on demand, and when the backup scripts or migrations change:
1. It builds the nine area databases the way production does, each with its own login.
2. It backs it up with the same options as the nightly job.
3. It restores the backup into an empty database.
4. It compares the row count and a content checksum of every table.
5. It starts the API on the restored copy.

Its summary records the backup and restore times. Watch those times as the data grows: they are the floor of the RTO.

Twice a year, also rehearse a PITR restore in the cloud console into a scratch instance, and note how long it took.

## Restoring in an incident

1. **Decide the point:** just before the bad change. The audit log (staff app → Audit log) and deploy times help.
2. **Restore next to production, never over it:**
   - **PITR:** restore to that time into a new instance.
   - **Nightly backup:** download the run's folder from the bucket. For each area to restore (usually all nine, so they match in time), create an empty database and run `devops/backup/restore.sh <area>.dump <new database URL>`. The script checks the checksum against `SHA256SUMS`, refuses a database that is not empty, restores, and prints rows per table.
3. **Check it:** run `devops/backup/row-counts.sql` against it. Open a known property and the latest jobs.
4. **Switch over:**
   - Scale the API to 0: `kubectl -n property-intelligence scale deployment/backend-api --replicas=0`.
   - Point the `DATABASE_URL_<AREA>` values in `pi-api-secrets` at the restored databases.
   - Scale back up.
5. **Afterwards:**
   - Work since the restore point is lost unless you copy it across by hand from the old database. Keep the old database until that is decided.
   - Write down what happened and how long each step took.
