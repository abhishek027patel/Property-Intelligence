# Backend — microservices (target architecture, SSOT 42–47, A.47)

The polyglot service layout from the plan. **The MVP runs on `backend/monolith`** (SSOT v2.1, Section 42);
this folder is the target architecture, built to the same API contract and event names so services can
take over from monolith modules one at a time.

| Service | Technology (SSOT) | Port | Owns | Status |
|---|---|---|---|---|
| `gateway` | ASP.NET Core 10 + YARP (SSOT 44) | 8080 | Routing, correlation ids, rate limiting, idempotency-key check, Keycloak token verification | Built (default) |
| `gateway-kong` | Kong 3.9 open source, DB-less (option) | 8000 | Same routes and checks as `gateway`, declarative `kong.yml` | Built — profile `kong`, see [gateway-kong/README.md](gateway-kong/README.md) |
| `property-service` | Spring Boot 4.2, Java 21 (SSOT 43) | 8081 | Property ID, intake | Built |
| `inspection-service` | Spring Boot 4.2, Java 21 (SSOT 43) | 8082 | Job workflow, scheduling, QA, audit | Built (ops API); inspector drafts are in the monolith only |
| `document-service` | Django 5 + DRF (SSOT 45) | 8083 | Documents, SSOT 21 statuses, missing-documents list; support, privacy, settings; partners (vendors, quotes, projects) in their own database | Built |
| `evidence-service` | FastAPI (SSOT 46) | 8084 | Evidence metadata, upload slots, integrity check | Built |
| `ai-service` | FastAPI (SSOT 46) | 8085 | Property assistant, AI help for staff (asked over `/internal/ai` by the service that owns the record), model routing, checks of every answer, AI request log | Built |
| `notification-service` | Node.js + kafkajs (SSOT 47) | 8086 | Phone apps: supported versions and the devices people sign in on. Tells people what happened by e-mail, WhatsApp and phone: it runs the monolith's notifications module on the services' events and asks for the current booking, vendor or quote when a message goes out | Built |
| `design-service` | Node.js, TypeScript (ADR-006) | 8087 | The Design Studio and the product catalogue, by running the monolith's own modules (`backend/monolith/src/modules/design`, `…/catalog`): change them there. Closed unless `STUDIO_ENABLED=true` | Built |
| `account-service` | Node.js, TypeScript (ADR-006) | 8088 | Unused accounts, the locked archive of deleted people, and removing sign-ins from Keycloak, by running the monolith's own accounts module (`backend/monolith/src/modules/accounts`): change it there. Its rules are off unless `ACCOUNT_LIFECYCLE_ENABLED=true` (the same on document-service and the gateway); removing sign-ins works either way | Built |

## How requests are routed (strangler pattern)

[`routes.json`](routes.json) plans every contract operation: the service that will own it and its **data group** (core, evidence, documents, assistant, payments, support, privacy, configuration, analytics, platform). A group is switched over as a whole by setting `"live": true`; `scripts/gen-gateways.mjs` then writes both gateways' routes (YARP `gateway/appsettings.json` and Kong `gateway-kong/kong.yml`). Everything else falls through to `backend/monolith`, which implements the whole contract.

Groups switch over whole because each service has its own database and the monolith does not publish or consume events yet: if only some operations moved, a property created in property-service would be invisible to the monolith's booking. CI's parity check fails when:

- a live group has an operation its service does not implement (a guaranteed 404);
- a live group reads data from a group still on the monolith, or a group still on the monolith reads a live group's data (split data);
- the gateway files are stale.

**No group is live yet: the gateway sends every request to the monolith.** Services are built and tested group by group, and a group goes live when the check passes.

```bash
node backend/microservices/scripts/parity.mjs            # progress per group
node backend/microservices/scripts/parity.mjs --markdown # the full table
node backend/microservices/scripts/gen-access.mjs        # Access.java for the Spring services, from packages/domain/src/access.ts
```

The Spring services check permissions themselves as well as at the gateway (`security/Actor.java`, from the gateway's `X-Actor-*` headers). Their permission table is generated from `packages/domain/src/access.ts`, and CI fails if it drifts.

The target owner of every operation, the data each service keeps and the events between them are in [docs/architecture/microservices-ownership.md](../../docs/architecture/microservices-ownership.md).

## Run everything

```bash
docker compose -f backend/microservices/docker-compose.yml up --build
curl -H "X-Actor-Role: operations" http://localhost:8080/v1/ops/jobs
```

Infrastructure: PostgreSQL 16 (one database per service, `infra/postgres/init.sql`) and Redpanda
(Kafka-compatible). Topics: `property.events`, `inspection.events`.

## How the services talk

```text
client → gateway ──HTTP──► property / inspection / document / evidence / ai
property, inspection ──outbox──► Redpanda ──► notification-service
document, evidence ──outbox──► Redpanda ──► the services that keep a copy
```

Every service writes events to its own **outbox table in the same transaction** as the change
(SSOT 50, A.30). Each service relays its outbox to Redpanda when `KAFKA_ENABLED=true`.
Events follow the envelope in SSOT 101 and the names in `docs/architecture/bounded-contexts.md`.
No service calls another synchronously in a chain (SSOT 48).

## When something does not answer (SSOT 74, A.42)

| Where | Time limit | Circuit breaker |
|---|---|---|
| Gateway → services | 5 s to connect, 75 s without a sign of life | YARP's passive health check: ten requests in a minute, half without an answer, then 30 s pause; one JSON problem for the caller |
| inspection-service → Razorpay | 20 s | `payments/CircuitBreaker.java` |
| evidence-, document-service → file storage | 30 s | `breaker.py` |
| ai-service → AI provider | 60 s | `breaker.py` |
| document-service → other services | 20 s | `breaker.py`, one per service |
| account-service → other services, e-mail, Keycloak | 10 s | the same, one per service |
| design-service → other services, file storage | 10 s (ai-service 65 s), 30 s | the monolith's `circuit-breaker.ts`, one per service |
| Gateway → Keycloak's admin API | 10 s | none: only staff pages wait for it |

The breakers follow `backend/monolith/src/platform/circuit-breaker.ts`: five failures in a minute, then 30 s pause, then one call tries it. The Kong option has the same time limits but no breaker; run YARP in production.

## The same request twice

The gateway keeps the answer to a write with an `Idempotency-Key` (`gateway/Idempotency.cs`, as in the monolith's `http/idempotency.ts`), so a repeat gets the first answer and does nothing. It uses the platform database, and memory without one.

## The same as the monolith

```bash
node backend/microservices/compare/operations.mjs gateway > backend/microservices/compare/appsettings.json
docker compose -f backend/microservices/docker-compose.yml -f backend/microservices/compare/compose.yml up --build -d
node backend/microservices/compare/compare.mjs
```

It sends the same requests to both (`scenario.mjs`) and lists every difference in status, body and the headers our apps read, with the whole audit log at the end. CI runs it whenever either side changes. It fails on a difference that is not in `known-differences.json` with its reason, on one listed there that is gone, and on an operation that was never asked. When you change an operation or add one, change both sides and add its steps to the scenario.

What it cannot show: what no step asks, how fast each side is, and real sign-in, payments, e-mail and AI models (none is connected there; `compare/model.mjs` stands in for a model and shows that both sides ask it exactly the same).

## Shared rules

The job workflow (`inspection-service/.../Workflow.java`) is a direct port of
`packages/domain/src/job-workflow.ts`, with the same test cases in `WorkflowTest.java`.

## External services — not connected

| Integration | Where | Configure with | Behaviour now |
|---|---|---|---|
| AI model | `ai-service/app/providers.py` (`LLMProvider`) | `LLM_PROVIDER` = openai · anthropic · gemini · openai-compatible (+ `LLM_BASE_URL`), `LLM_API_KEY`, `LLM_MODEL` for every feature, or `LLM_MODEL_SMALL/MID/ADVANCED` per cost tier | Any provider; unset = **503** "AI model provider is not configured" (logged) |
| Object storage | `evidence-service/app/storage.py` (`ObjectStorage`) | `OBJECT_STORAGE_PROVIDER=s3` + bucket, region, keys, optional endpoint | S3-compatible: cloud (AWS, R2, Spaces, B2, GCS interop) or MinIO on your own servers; unset = **503** |
| E-mail / WhatsApp / phones | `notification-service/src/messages.ts` (the monolith's providers) | `NOTIFY_EMAIL_*`, `NOTIFY_WHATSAPP_PROVIDER` + `WHATSAPP_*`, `PUSH_PROVIDER` + `EXPO_ACCESS_TOKEN` (as in the monolith), `SERVICE_URLS` (inspection, documents), `INTERNAL_TOKEN` | Logged, not sent |
| Identity provider | `gateway/Program.cs` | `AUTH_MODE=oidc`, `OIDC_STAFF_ISSUER`, `OIDC_CUSTOMER_ISSUER`, `OIDC_AUDIENCE`, optional `OIDC_PARTNER_ISSUER` (vendors; without it none can sign in) and `OIDC_INTERNAL_URL` (or `OIDC_STAFF_INTERNAL_URL`, `OIDC_CUSTOMER_INTERNAL_URL`, `OIDC_PARTNER_INTERNAL_URL`) | The gateway verifies Keycloak tokens and passes the caller as `X-Actor-*` (client-sent values are discarded). `dev-header` is for development only. Services must only be reachable through the gateway. |
| Internal calls (privacy, integrations status) | `document-service/documents/peers.py`, `*/InternalToken.java`, `*/app/internal.py` | `INTERNAL_TOKEN` (same secret in every service), `SERVICE_URLS` in document- and evidence-service, `AI_SERVICE_URL` in inspection-service (`property=URL,inspection=URL,evidence=URL,ai=URL`) | Data export and account deletion call each service's `/internal/privacy/customers/{id}` directly; the admin integrations page asks inspection, evidence and ai-service for `/internal/integrations`. document-service also reads `AUTH_MODE` (and the `OIDC_*_ISSUER` values) only to show them; keep them the same as the gateway's. The gateways never route `/internal`; without the token the endpoints answer 503. |
| Audit log | `gateway/Audit.cs` | `AUDIT_DATABASE_URL` (Npgsql connection string; in memory when unset, development only) | Used once the platform group is live. The gateway records every successful write. A service describes a write with the `X-Audit-Detail` response header: base64url JSON `{action, entityType, entityId, before, after}`, kept small, with `actorId` and `actorName` when nobody is signed in (the payment provider). For a GET the detail is written before the answer leaves. The gateway removes the header before the response leaves. |
| Design Studio | `design-service/src/server.ts` | `STUDIO_ENABLED`, `DATABASE_URL` (or `DATABASE_URL_DESIGN` and `DATABASE_URL_CATALOG`), `SERVICE_URLS` (property, inspection, documents, ai), `RENDER_WORKER_TOKEN`, `DESIGN_AI_DAILY_LIMIT`, `DESIGN_RENDER_DAILY_LIMIT`, `CUSTOMER_APP_URL`, storage and virus check as below and above | Closed: every address answers 404, except privacy. Without a virus check, photos are refused; without the worker's token, no images |
| Unused accounts and the archive | `account-service/src/server.ts` | `ACCOUNT_LIFECYCLE_ENABLED` and the periods `ACCOUNT_*` (also on document-service), `DATABASE_URL`, `SERVICE_URLS` (inspection, documents, gateway), `NOTIFY_EMAIL_*`, `STAFF_`, `CUSTOMER_` and `PARTNER_ADMIN_CLIENT_SECRET` with the `OIDC_*` addresses, `CUSTOMER_`, `PARTNER_` and `STAFF_APP_URL`. On the gateway: `ACCOUNT_LIFECYCLE_ENABLED`, `INTERNAL_TOKEN` and `INTERNAL_PORT`, a port that must not be published | Off: nothing is recorded, sent or deactivated. Without e-mail nobody is warned, so nothing happens to an account. Without a client secret staff remove sign-ins by hand |
| Virus check of uploads | `uploads.py` in evidence- and document-service (the same file) | `MALWARE_SCANNER=clamav`, `CLAMAV_HOST`, `CLAMAV_PORT` | Real kind, size and checksum are always checked; a file is used only from its checked copy. Unset = not checked for viruses, and the integrations page says so. A scan that did not finish is never "clean" |

## Tests

| Service | Command |
|---|---|
| property-service, inspection-service | `mvn -B test`; with `STARTUP_TEST=true` and `DATABASE_URL` (an empty database) also a start on real PostgreSQL |
| document-service | `pip install -r requirements.txt && python manage.py test` |
| evidence-service, ai-service | `pip install -r requirements-dev.txt && pytest` |
| notification-service, design-service | `pnpm --filter @pi/notification-service test`, `pnpm --filter @pi/design-service test`; account-service the same way |
| gateway | `dotnet test ../gateway-tests` |
| all together | `compare/compare.mjs`, see above |

CI (`.github/workflows/ci.yml`) runs all of these and builds every image.
