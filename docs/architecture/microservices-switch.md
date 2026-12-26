# The switch to the microservices, and the way back

**Not decided. The monolith serves users.** The owner wants the services checked, not switched on (26 Dec 2026). This page says how a switch would go; CI rehearses it on every change to a backend (`node backend/microservices/compare/compare.mjs --rehearse`), with test data only.

## What moves

`backend/microservices/data-move` copies every record from the monolith's databases into the services' databases, with the copies the services keep of each other's records. It also goes the other way.

- Every record is taken there and back in memory first. A field that has no place in the services stops the move, and the message names it.
- One transaction per database, committed only when everything is ready. A problem leaves all databases as they were.
- It can be run again: only what differs is written. So most data can move days before, and the last run takes only the difference.
- It refuses a move that would undo work: when people have worked on the other side since the last move, or messages are still to be sent.
- Records are never deleted. Those that only one side has are listed.

Files do not move: both sides use the same bucket (`OBJECT_STORAGE_PROVIDER=s3`). With a local disk, copy the folder.

Not moved: request counters, and the answers kept for repeated requests (idempotency). A request that is sent before the switch and repeated by the browser after it is done again. The pause below keeps this from happening.

## Before a switch

1. The comparison and the rehearsal are green.
2. A load test on staging (`LOAD_TEST_HOST=<name> USERS=500 SECONDS=300 node backend/microservices/compare/load.mjs https://<name>`), with the databases' `max_connections` checked.
3. Real e-mail, WhatsApp, phone, payment and AI providers tried on staging through the services.
4. A backup of every database, and a restore of it tried.
5. Services running with empty databases, the same secrets and providers as the monolith, and their event broker empty.

## The switch

1. Announce a pause (the banner on the Site page). Close the ingress to visitors; leave the monolith running.
2. Wait until `select count(*) from platform.outbox where delivered_at is null and failed_at is null` is 0 in every monolith database. The check that each change reached the audit log waits up to half an hour.
3. Stop the monolith.
4. `pnpm --filter @pi/data-move move to-services --dry-run`, then without `--dry-run`.
5. Point the websites and phone apps (`API_URL`, the API's address) to the gateway. Check sign-in, a report, a booking and a staff page.
6. Open the ingress.

## Going back

1. Close the ingress; leave the services running until their outboxes are empty.
2. `move to-monolith --dry-run`, then without it. What people did in the services since the switch is added to the monolith's records.
3. Start the monolith, point the websites and phone apps back, open the ingress.

Settings: `MONOLITH_DATABASE_URL` or `MONOLITH_DATABASE_URL_<AREA>`; `SERVICES_DATABASE_URL` with `{name}` for the database, or `SERVICES_DATABASE_URL_<NAME>`. Run it where both can be reached, never from a laptop over the internet.

## What the rehearsal does not show

How long the move takes with real amounts of data, and how many users the services can serve. Both belong to the load test on staging.
