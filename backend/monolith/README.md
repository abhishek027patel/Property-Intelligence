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

Requests need an `Idempotency-Key` header on POST/PUT. Until real sign-in exists, set
`X-Actor-Role: customer | inspector | operations | qa` (AUTH_MODE=dev-header). **Do not deploy with real
data until authentication is implemented.**

## Layout

```text
src/
  app.ts            wiring: stores, modules, middleware
  server.ts         process entry, migrations, graceful shutdown
  config.ts         environment variables
  domain/           types shared with the frontend (copied; move to packages/domain later)
  http/             problem details, correlation id, auth placeholder, idempotency, validation
  platform/         aggregate store (memory | postgres) + transactional outbox, event bus, relay, integrations
  modules/
    property/       intake, Property ID, workspace read model
    inspection/     inspector jobs, checklist, drafts, submit (re-checks completeness rules)
    operations/     job workflow actions (payment, schedule, QA, approve, deliver, cancel, refund)
    evidence/       upload slots — media goes straight to object storage
    intelligence/   property assistant: context retrieval, prompt, AI request log
    notifications/  reacts to events (log only until a provider is set)
migrations/         SQL, one schema per module
test/               node:test — API tests use in-memory storage
```

## External services — not connected yet

| Integration | Port (interface) | Environment variables (unset) | Behaviour now |
|---|---|---|---|
| AI model | `LlmProvider` | `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` | Assistant answers prepared sample questions; other questions return **503 not configured** (logged in the AI request log) |
| Object storage | `ObjectStorage` | `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_REGION` | Upload requests return **503** |
| Payments | `PaymentGateway` | `PAYMENT_PROVIDER` | Operations record payments manually |
| Notifications | `Notifier` | — | Logged, not sent |
| Event broker | `ExternalPublisher` | `KAFKA_BROKERS` | Events stay in the outbox and are delivered in-process |

To connect one: add an adapter class next to the "not configured" one in `src/platform/integrations.ts`
and select it in `createIntegrations`. Keys only via environment variables or a secrets manager.
