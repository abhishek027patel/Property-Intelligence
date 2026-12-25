# Completing the microservices

Decided by the owner on 25 Dec 2026: the service layout in `backend/microservices` is completed to match the monolith. The monolith keeps serving users until the owner approves the switch, so a launch does not wait for this.

Where it stood that day: 86 of 192 operations (`node backend/microservices/scripts/parity.mjs`), and those 86 written before most of the audit fixes.

| Step | What | State |
|---|---|---|
| 1 | Circuit breakers in the monolith | Done, 25 Dec 2026 |
| 2 | Safe base: .NET 10 and Spring Boot 4.2 (approved 25 Dec 2026), breakers and time limits in the services and the gateway | Done, 25 Dec 2026 |
| 3 | One behaviour: the same API tests and the buyer journey run against both; the 86 brought up to date | |
| 4 | Core finished: Passport, decision, report PDF, report corrections, photos, documents, cost library, phone apps (38 operations) | |
| 5 | Partners: vendors, leads, quotes, projects (29) | |
| 6 | Design Studio as its own service in TypeScript (39, ADR-006), still closed | |
| 7 | Events between services, moving the data, load test, rehearsal of the switch and of going back | |

Until the switch, a new feature is built in the monolith first and listed in `routes.json`. `docs/architecture/microservices-ownership.md` says which service owns what.
