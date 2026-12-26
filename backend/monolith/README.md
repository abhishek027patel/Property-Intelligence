# API — modular monolith

Express 5 + TypeScript, Node 22. **The MVP backend** (SSOT 42, ADR-002): one service, one module per bounded context, one PostgreSQL schema per module. It compiles the shared rules from [`packages/domain`](../../packages/domain), so the frontends and the API cannot disagree.

```bash
pnpm install                                     # from the repository root
pnpm --filter @pi/backend-monolith dev           # http://localhost:8080 · in-memory · sample data
pnpm --filter @pi/backend-monolith test          # API, contract, storage, sign-in, payments, notifications
```

With PostgreSQL (migrations in `migrations/` run at start-up under an advisory lock, so replicas can start together):

```bash
STORAGE=postgres DATABASE_URL=postgres://pi:pi@localhost:5432/pi pnpm --filter @pi/backend-monolith dev
```

## Modules

| Module | Owns |
|---|---|
| `property` | Intake, Property ID, the workspace read model |
| `customer` | My properties, booking (with terms acceptance), payment links |
| `inspection` | Inspector jobs, checklists, drafts, submit with server-side completeness rules |
| `operations` | Job workflow: payment, schedule, QA, approve, deliver, cancel, refund |
| `evidence` | Signed upload slots, resumable uploads in 5 MiB parts, SHA-256 integrity check, downloads |
| `documents` | Customer documents through the SSOT 21 statuses; what is usually missing |
| `reports` | Authoring, versions, readiness checks, publishing to the customer |
| `payments` | Manual records, Razorpay links and signed webhook, reconciliation |
| `inspectors` | Profiles, cities, leave, capacity, quality signals |
| `support` | Questions, complaints, disputes through the SSOT 90 stages |
| `checklists` | Versioned checklists; second-person approval publishes |
| `properties-admin` | Search, likely duplicates, merge within one customer |
| `management` | Products and prices, analytics, AI usage and cost, integrations status |
| `privacy` | Consent records, data export, account deletion workflow |
| `intelligence` | Property assistant: context retrieval, any AI provider, request log |
| `notifications` | Email and WhatsApp on business events |
| `mobile` | App version check before sign-in, the person's devices (check-in, list, remove) |
| `identity` · `admin` | Token verification (Keycloak JWKS) · `/v1/me`, metrics, audit log and CSV export |

```text
src/
  app.ts  server.ts  config.ts  telemetry.ts
  domain/      re-exports of packages/domain (compiled in)
  http/        problem details, correlation id, auth, permissions, CORS, idempotency, validation (zod)
  platform/    aggregate store (memory | postgres) + outbox, event bus, audit log, storage, AI, payments, messages, metrics
  modules/     one folder per module above
migrations/    one folder per database area (ADR-005): <area>/001_<area>.sql, later changes as 002_…
test/          node:test; API tests run on in-memory storage
```

## Sign-in

| `AUTH_MODE` | How callers identify | Use |
|---|---|---|
| `oidc` | Keycloak access tokens (`OIDC_STAFF_ISSUER`, `OIDC_CUSTOMER_ISSUER`, `OIDC_AUDIENCE`, optional `OIDC_INTERNAL_URL`) | Anything with real people |
| `dev-header` | `X-Actor-Role` (comma-separated), `X-Actor-Id`, `X-Actor-Name`, `X-Actor-Email` | Development and tests. Refused when `NODE_ENV=production` unless `ALLOW_DEV_AUTH=true` |

Permissions are per action in [`packages/domain/src/access.ts`](../../packages/domain/src/access.ts). Customer-realm tokens never get staff roles. Customers only ever see their own properties; anything else is "not found".

## Configuration

| Area | Variables | Unset |
|---|---|---|
| Server | `PORT` (8080), `CORS_ORIGINS`, `CUSTOMER_APP_URL`, `PARTNER_APP_URL`, `STAFF_APP_URL`, `STUDIO_APP_URL` (optional: links to quotes for designs), `PUBLIC_API_URL`, `SEED_SAMPLE_DATA` (on; off in production) | Local defaults |
| Request limits | `RATE_LIMITS` (on; `off` to disable), `TRUSTED_PROXIES` (`loopback, linklocal, uniquelocal`; `none` if the API faces the internet directly) | Counters shared by every copy in Redis with `REDIS_URL`, or in PostgreSQL with `RATE_LIMIT_STORE=postgres` (the default with `STORAGE=postgres` and no Redis; unlogged table, migration 009), per copy with `memory`; if they cannot be reached a copy falls back to its own counters. Limits in `packages/domain/src/rate-limits.json`: per address before sign-in, per account after it, stricter for coupon checks, the assistant, bookings, exports, invitations and payment links. 429 with `Retry-After`. The gateway applies the same table. |
| Redis (ADR-007) | `REDIS_URL` (`redis://` or `rediss://`, with login and password) | Request limits as above, and no cache of public reads. With it, the API still starts and works while Redis is away. |
| Database connections | `DB_POOL_MAX` (20 with one shared database, 5 per database when separate; the six quiet areas at most 2), `DB_STATEMENT_TIMEOUT_MS` (15000) | Per copy of the API. Copies × pool must stay under PostgreSQL's `max_connections`, or use PgBouncer. A request waits at most 5 s for a free connection. |
| Database | `STORAGE=postgres`; `DATABASE_URL_<AREA>` per business area (PLATFORM, PROPERTY, PASSPORT, INSPECTION, OPERATIONS, REPORTS, EVIDENCE, DOCUMENTS, PRIVACY, PARTNERS, DESIGN), any area without one uses `DATABASE_URL` | In memory (lost on restart; refused in production unless `ALLOW_MEMORY_STORAGE=true`). Production refuses areas sharing a database unless `ALLOW_SHARED_DATABASE=true` (ADR-005). `devops/postgres/create-databases.sh` creates the databases and their logins; migrations are in `migrations/<area>/`. |
| Files | `OBJECT_STORAGE_PROVIDER` = `local` · `s3`. Local: `OBJECT_STORAGE_LOCAL_DIR`, `OBJECT_STORAGE_SIGNING_KEY`. S3: `OBJECT_STORAGE_BUCKET`, `_REGION`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`, optional `_ENDPOINT`, `_FORCE_PATH_STYLE=true` (MinIO) | Local disk |
| Virus check for uploads | `MALWARE_SCANNER=clamav`, `CLAMAV_HOST`, `CLAMAV_PORT` (3310); `off` for development only | Documents, vendor files, inspectors' photos and videos, and catalogue 3D files are accepted without a virus check (startup warns); Design Studio photos are refused with 503. If ClamAV is set but does not answer, uploads wait: nothing unchecked is accepted. Videos are up to 200 MB, so ClamAV needs `StreamMaxLength` and `MaxFileSize` of 210M (its own default is lower), `MaxScanSize` 420M and `AlertExceedsMax yes`; Compose and Kubernetes set them |
| AI model | `LLM_PROVIDER` = `openai` · `anthropic` · `gemini` · `openai-compatible`; `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL` | Prepared sample answers only; other questions get 503 |
| Design Studio (SSOT 137) | `STUDIO_ENABLED=true` turns on the design API (`/v1/designs`, `/v1/design-templates`) | Off: every design route answers 404 |
| Unused accounts (customers, vendors, staff) and the locked archive | `ACCOUNT_LIFECYCLE_ENABLED=true`, with an e-mail provider; for staff also `STAFF_ADMIN_CLIENT_SECRET`; optional `ACCOUNT_INACTIVE_DAYS` (90), `ACCOUNT_DELETE_AFTER_DAYS` (365), `ACCOUNT_ARCHIVE_DAYS` (365), `ACCOUNT_BILLING_YEARS` (8) | Off: no sign-in is recorded, nobody is written to, deactivated or deleted by itself, and a deletion erases at once |
| Removing sign-ins after a deletion | `CUSTOMER_ADMIN_CLIENT_SECRET`, `PARTNER_ADMIN_CLIENT_SECRET` (`devops/keycloak/README.md`) | Staff delete the sign-in in Keycloak and record it |
| Photo-quality images of designs | `RENDER_WORKER_TOKEN` (at least 32 characters, the same on the worker: `workers/render/README.md`), `DESIGN_RENDER_DAILY_LIMIT` (5 per customer per day) | The Studio says images cannot be made; the 3D view works |
| Design Studio AI (SSOT 137.5) | `LLM_*` as above, a passing `design-change` evaluation, `DESIGN_AI_DAILY_LIMIT` (40 AI changes per customer per day) | Chat works by fixed rules only, and says so |
| AI release gates (SSOT 25) | `AI_ALLOW_UNEVALUATED=true` runs AI features without a passing evaluation: development and tests only (see `evals/README.md`) | Features run only with a passing evaluation for their current prompt version; otherwise 503 `ai-not-released` |
| Payments | `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Staff record payments manually |
| Email | `NOTIFY_EMAIL_PROVIDER` = `resend` · `sendgrid` · `postmark`, `NOTIFY_EMAIL_API_KEY`, `NOTIFY_EMAIL_FROM` | Logged, not sent |
| WhatsApp | `NOTIFY_WHATSAPP_PROVIDER=whatsapp-cloud`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, optional `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_LANGUAGE` | Logged, not sent. Needs approved templates `pi_payment_received`, `pi_inspection_scheduled`, `pi_report_ready`, `pi_inspection_cancelled`, `pi_refund_completed` |
| Push to the apps | `PUSH_PROVIDER=expo`, `EXPO_ACCESS_TOKEN` (only if the Expo project requires it) | Messages are only logged. Inspectors get a push when a job is scheduled, sent back by QA or cancelled: property and time, never the customer |
| Mobile apps | `MOBILE_INSPECTOR_MIN_VERSION`, `MOBILE_INSPECTOR_LATEST_VERSION`, `MOBILE_INSPECTOR_ANDROID_URL`, `MOBILE_INSPECTOR_IOS_URL`, and the same with `MOBILE_CUSTOMER_` | Every version accepted, no update offered. Below the minimum the app must update before it can be used |
| Telemetry | `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_HEADERS` | Off |
| Events | `KAFKA_BROKERS` | Outbox delivered in-process |

**Files:** the client gets a signed upload link, PUTs the file, then `…/complete` checks size and SHA-256. S3 works with AWS, Cloudflare R2, MinIO, DigitalOcean Spaces, Backblaze B2 and Google Cloud Storage (interop); the bucket needs a CORS rule allowing `PUT` with `Content-Type` from the app origins.

**Resumable uploads (mobile, SSOT 141.5):** `POST /v1/evidence/uploads` with `resumable: true` (required above 25 MB, up to 200 MB) starts a multipart upload. The app asks `POST …/parts/{n}` for each part's signed link (5 MiB, the last one smaller; ask again when a link expires), `GET …/parts` to see what is still missing after a break, then `…/complete` joins the parts and checks size and SHA-256. Works on local disk and on any S3-compatible store. Set a lifecycle rule on the bucket to abort incomplete multipart uploads after 7 days.

**AI:** every call is logged with provider, model, tokens and latency, and shows up in the staff app's AI usage screen. Model answers are always labelled as AI-generated and needing review. Errors never contain keys.

**Payments:** point the Razorpay webhook at `POST /v1/payments/webhooks/razorpay` (event `payment_link.paid`); the signature is checked on the raw body.

## Observability

Structured JSON logs with correlation and trace ids. With `OTEL_EXPORTER_OTLP_ENDPOINT` set: traces for HTTP, Express and PostgreSQL (statement text, never values), and metrics `pi.ai.requests`, `pi.ai.duration`, `pi.ai.tokens`, `pi.domain.events`, `pi.outbox.given_up` and `pi.database.up`. Health: `GET /healthz` (alive), `GET /readyz` (503 only when the platform database is away; `degraded` and `unavailable` when another area's is). Events that could not be delivered: [docs/operations/events.md](../../docs/operations/events.md).

## Adding an integration

Every adapter gets its `fetch` from `createIntegrations`, which puts a circuit breaker around it (`src/platform/circuit-breaker.ts`): add the service's name to `Service` and pass `http("…")`.

Write an adapter next to the "not configured" one in `src/platform/`, select it in `createIntegrations`, and read keys only from the environment or a secrets manager.
