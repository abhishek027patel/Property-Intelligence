# Completing the microservices

Decided by the owner on 25 Dec 2026: the service layout in `backend/microservices` is completed to match the monolith. The monolith keeps serving users until the owner approves the switch, so a launch does not wait for this.

Where it stood that day: 86 of 192 operations (`node backend/microservices/scripts/parity.mjs`), and those 86 written before most of the audit fixes.

| Step | What | State |
|---|---|---|
| 1 | Circuit breakers in the monolith | Done, 25 Dec 2026 |
| 2 | Safe base: .NET 10 and Spring Boot 4.2 (approved 25 Dec 2026), breakers and time limits in the services and the gateway | Done, 25 Dec 2026 |
| 3 | One behaviour: the same requests go to both on every change, and the 86 are brought up to date | Done, 25 Dec 2026 |
| 4 | Core finished: Passport, decision, report PDF, report corrections, photos, documents, cost library, phone apps (38 operations) | Done. Part 1, 25 Dec 2026: Passport and report PDF (14). Part 2, 25 Dec 2026: buying decision and report corrections (8). Part 3, 26 Dec 2026: uploads in parts, thumbnails, cost library, page error reports (8). Part 4, 26 Dec 2026: phone apps and AI help for staff (8) |
| 5 | Partners: vendors, leads, quotes, projects (29) | Done, 26 Dec 2026. In document-service with their own database |
| 6 | Design Studio as its own service in TypeScript (39, ADR-006), still closed | Done, 26 Dec 2026. `design-service` runs the monolith's own Studio and catalogue modules |
<<<<<<< HEAD
| 7 | Events between services, moving the data, load test, rehearsal of the switch and of going back | Part 1, 26 Dec 2026: messages by e-mail, WhatsApp and phone. Part 2: moving the data both ways, rehearsed in CI (`microservices-switch.md`). Left: a load test on staging. No switch: the owner wants it checked only |
=======
| 7 | Events between services, moving the data, load test, rehearsal of the switch and of going back | Part 1, 26 Dec 2026: messages by e-mail, WhatsApp and phone. No switch: the owner wants it checked only |
>>>>>>> origin/main

Step 3 compares requests, not screens: `backend/microservices/compare` sends about 700 to each side, from intake to a deleted account with the refusals in between. The first run found 1 of 86 operations the same, the last one all 86. The screens' own journey (`e2e/journeys`) runs on the services once step 4 has the operations it needs.

Until the switch, a new feature is built in the monolith first and listed in `routes.json`. `docs/architecture/microservices-ownership.md` says which service owns what.
