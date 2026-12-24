# ADR-005: A database per business area, and sign-in data per audience

Date: 16 Dec 2026. Status: accepted (product owner).

## Context

The monolith kept every module in one PostgreSQL database: one schema per module, one login for all of it (ADR-002). SSOT 51 asks for logical ownership per area (Property DB, Inspection DB, Evidence DB, Document DB, Passport DB, Identity DB…). It allows one shared cluster at the MVP, with physical separation later. The product owner asked for the data to be kept separate in the monolith too, including separate data for customers, workforce and partners.

Records such as a booking, a report or a property are read by both the customer and staff. So splitting the business data by audience would mean copying records between databases and keeping the copies in step. Splitting by business area does not.

## Decision

1. **Business data: one database per business area**, each with its own login:

   | Area | What it holds |
   | --- | --- |
   | platform | Settings, audit log, AI request log, request-limit counters |
   | property | Properties |
   | passport | Owner entries |
   | inspection | Inspector jobs, field drafts, checklist versions |
   | operations | Bookings and jobs, inspectors, support cases, payments |
   | reports | Report drafts, published workspaces, cost library |
   | evidence | Photos and their checks |
   | documents | Documents and their review |
   | privacy | Consent records and deletion requests |
   | partners | Vendors, quote requests, quotes, vendor projects and their files (added 16 Dec 2026 with the vendor portal) |
   | design | Design Studio designs and every saved version (added 21 Dec 2026; floor plans are security-sensitive, SSOT 137.13) |

   - The API opens one pool per database (`DATABASE_URL_<AREA>`). A module's records are reachable only through its area's pool, and each area's login can connect only to its own database (`devops/postgres/create-databases.sh`).
   - Each database has its own outbox, written in the same transaction as its records. The relay reads all of them.
   - Migrations live in `backend/monolith/migrations/<area>/`.
   - Production refuses to start with areas sharing a database, unless `ALLOW_SHARED_DATABASE=true` is set (demos only). Development and tests may use one `DATABASE_URL` for everything.
   - At the MVP the databases may share one PostgreSQL server. Moving an area to its own server is a change of its URL.
2. **Sign-in data: separate per audience.** Customers, staff and (later) partners each have their own Keycloak realm, served by their own Keycloak instance with its own database, so an account in one audience cannot exist in, or be reached from, another.

## Consequences

- A change that spans two areas cannot be one database transaction. It already wasn't in practice: modules talk through the API and through events (SSOT 50), never across tables.
- Backups and restores are per database. The nightly job and the rehearsal cover every area.
- More connections. The default pool is 5 per database per API copy when areas are separate (`DB_POOL_MAX`), and 2 for the six quiet areas: 42 per copy. Use PgBouncer if pods × databases × pool nears the server's limit.
- The microservices already own their data per service; this brings the monolith in line, so moving an area out later does not move its data.
