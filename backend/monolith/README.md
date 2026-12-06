# Backend — modular monolith (Express + TypeScript)

The MVP backend (SSOT 42): **one deployable service**, one module per bounded context
(`docs/architecture/bounded-contexts.md`), each owning its own PostgreSQL schema.
It implements the draft API in `backend/contracts/openapi/property-intelligence.v1.yaml`.

Why Express + TypeScript: the business rules and types already exist in TypeScript in the frontend
(`lib/inspection/rules.ts`, `lib/operations/workflow.ts`) and are reused here with the same tests.

## Run

```bash
pnpm install                                   # from the repository root
pnpm --filter @pi/backend-monolith dev         # http://localhost:8080, in-memory storage + sample data
pnpm --filter @pi/backend-monolith test        # API + rules tests
```

With PostgreSQL:

```bash
STORAGE=postgres DATABASE_URL=postgres://pi:pi@localhost:5432/pi pnpm --filter @pi/backend-monolith dev
```

Migrations in `migrations/` run on start (or `pnpm --filter @pi/backend-monolith migrate`).

Requests need an `Idempotency-Key` header on POST/PUT. In development, set
`X-Actor-Role: customer | inspector | operations | qa | inspector_lead | platform_admin | security_admin` (comma-separated for several; AUTH_MODE=dev-header). With `AUTH_MODE=oidc` the API verifies Keycloak tokens instead (`OIDC_STAFF_ISSUER`, `OIDC_CUSTOMER_ISSUER`, `OIDC_AUDIENCE`, optional `OIDC_INTERNAL_URL`; ADR-004). In production (`NODE_ENV=production`) the server refuses to start in dev-header mode unless `ALLOW_DEV_AUTH=true` (sample-data demos only). `CORS_ORIGINS` lists the browser apps allowed to call it.

## Layout

```text
src/
  app.ts            wiring: stores, modules, middleware
  server.ts         process entry, migrations, graceful shutdown
  config.ts         environment variables
  domain/           re-exports of packages/domain (one source for frontend and backend rules; compiled in)
  http/             problem details, correlation id, authentication, permissions, CORS, idempotency, validation
  platform/         aggregate store (memory | postgres) + transactional outbox, event bus, relay, integrations, audit log
  modules/
    property/       intake, Property ID, workspace read model
    inspection/     inspector jobs, checklist, drafts, submit (re-checks completeness rules)
    operations/     job workflow actions (payment, schedule, QA, approve, deliver, cancel, refund)
    evidence/       upload slots — media goes straight to object storage
    intelligence/   property assistant: context retrieval, prompt, AI request log
    notifications/  reacts to events (log only until a provider is set)
    identity/       Keycloak access-token verification (node:crypto, JWKS)
    reports/        report authoring: drafts, versions, If-Match, readiness checks (gate approval)
    payments/       manual payments and refunds with references; reconciliation
    inspectors/     profiles, cities, absences, capacity; workload
    admin/          /v1/me, dashboard metrics, audit log query and CSV export
migrations/         SQL, one schema per module
test/               node:test — API tests use in-memory storage
```

## External services — not connected yet

| Integration | Port (interface) | Environment variables (unset) | Behaviour now |
|---|---|---|---|
| AI model | `LlmProvider` (`src/platform/llm-providers.ts`) | `LLM_PROVIDER` = `openai` · `anthropic` · `gemini` · `openai-compatible`; `LLM_MODEL`; `LLM_API_KEY`; `LLM_BASE_URL` (required for `openai-compatible`, e.g. `http://localhost:11434/v1` for Ollama) | **Any provider** — not tied to one vendor. Unset: assistant answers prepared sample questions; other questions return **503 not configured**. Every call is logged (provider, model, tokens, latency). Errors never include keys. |
| Object storage | `ObjectStorage` | `OBJECT_STORAGE_PROVIDER` = `local` (default) · `s3` · `none`. Local: `OBJECT_STORAGE_LOCAL_DIR` (`./data/objects`), `PUBLIC_API_URL`, `OBJECT_STORAGE_SIGNING_KEY`. S3: `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_REGION` (`auto` for R2), `OBJECT_STORAGE_ACCESS_KEY_ID`, `OBJECT_STORAGE_SECRET_ACCESS_KEY`, optional `OBJECT_STORAGE_ENDPOINT` and `OBJECT_STORAGE_FORCE_PATH_STYLE=true` (MinIO) | **Your choice.** Same flow for both: signed upload link → client PUTs the file → `POST /v1/evidence/{id}/complete` checks size and SHA-256 → `GET /v1/evidence/{id}/content` for staff. Local = one server, back up the folder. S3 works with AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces, Backblaze B2, Google Cloud Storage (interop); the bucket needs a CORS rule allowing `PUT` with `Content-Type` from the workforce app origin. |
| Payments | `PaymentGateway` (`src/platform/razorpay.ts`) | `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CUSTOMER_APP_URL` | **Optional.** Customer gets a Razorpay Payment Link (`POST /v1/me/jobs/{id}/payment-link`); the signed webhook `POST /v1/payments/webhooks/razorpay` (event `payment_link.paid`) marks the job paid and records the payment. Point the Razorpay webhook at that URL. Unset: operations record payments manually (always available). |
| Notifications | `Notifier` (`src/platform/notifiers.ts`, messages in `src/modules/notifications/templates.ts`) | `NOTIFY_EMAIL_PROVIDER` = resend · sendgrid · postmark (+ `NOTIFY_EMAIL_API_KEY`, `NOTIFY_EMAIL_FROM`); `NOTIFY_WHATSAPP_PROVIDER=whatsapp-cloud` (+ `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, optional `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_LANGUAGE`) | **Optional, per deployment.** The customer who booked gets payment received, inspection scheduled, report ready, cancelled and refund messages: email to their sign-in address, WhatsApp only if they opted in at booking. WhatsApp needs approved templates named `pi_payment_received`, `pi_inspection_scheduled`, `pi_report_ready`, `pi_inspection_cancelled`, `pi_refund_completed` with body parameters in the order shown in `templates.ts`. Unset: logged, not sent. Failures are logged and never block the workflow. |
| Event broker | `ExternalPublisher` | `KAFKA_BROKERS` | Events stay in the outbox and are delivered in-process |

To connect one: add an adapter class next to the "not configured" one in `src/platform/integrations.ts`
and select it in `createIntegrations`. Keys only via environment variables or a secrets manager.
