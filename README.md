<div align="center">

# Property Intelligence

**Know the home before you commit.**
Independent, evidence-backed Property Health Reports for resale home buyers in India.

[![CI](https://github.com/abhishek027patel/Property-Intelligence/actions/workflows/ci.yml/badge.svg)](https://github.com/abhishek027patel/Property-Intelligence/actions/workflows/ci.yml)
[![Lint](https://github.com/abhishek027patel/Property-Intelligence/actions/workflows/lint.yml/badge.svg)](https://github.com/abhishek027patel/Property-Intelligence/actions/workflows/lint.yml)
[![Security](https://github.com/abhishek027patel/Property-Intelligence/actions/workflows/security.yml/badge.svg)](https://github.com/abhishek027patel/Property-Intelligence/actions/workflows/security.yml)

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Keycloak](https://img.shields.io/badge/Keycloak-26-4D4D4D?logo=keycloak&logoColor=white)
![OpenTelemetry](https://img.shields.io/badge/OpenTelemetry-OTLP-425CC7?logo=opentelemetry&logoColor=white)

</div>

---

## What it is

A buyer adds the home they are considering. An independent inspector visits, captures evidence on a phone (offline if needed), and the platform turns it into a **Property Health Report**: what was assessed, what was found, how sure we are and why, what it might cost, and what to do next. Staff run every job through scheduling, quality review and approval before the customer sees anything.

It is **not** a listing marketplace, and it never sells the buyer a conclusion it cannot trace to evidence.

## The rules the product never breaks

| Rule | In practice |
|---|---|
| **Every claim is traceable** | Each finding links to the photos, measurements and documents behind it. |
| **Trust has three dimensions** | Assessment coverage, verification level and issue lifecycle are shown separately, never merged into one score. |
| **Not assessed is not passed** | A system nobody looked at says so; it is never shown as healthy. |
| **AI-detected is not verified** | AI output is labelled and needs a person before it becomes a finding. |
| **Confidence is a band with a reason** | Low / Medium / High plus its basis, never a percentage. |
| **Estimate ≠ quote ≠ actual cost** | Money is shown as INR ranges with its source. |
| **Documents are not a title guarantee** | Document review supports decisions; it does not certify ownership. |
| **Sample data is labelled** | Anything illustrative carries a visible sample tag. |

## How it fits together

```mermaid
flowchart LR
  subgraph Customers
    F["Customer web<br/>(Figma design)<br/>:3000"]
    V["Customer web<br/>(v0 design)<br/>:3001"]
  end
  subgraph Staff
    W["Workforce app<br/>:3002"]
    I["Inspector app (PWA)<br/>/inspector"]
  end
  F & V & W & I -->|"HTTPS + OIDC token"| API

  subgraph API["API · Express + TypeScript modular monolith :8080"]
    direction TB
    M1[Property · Customer · Documents]
    M2[Inspection · Operations · Reports]
    M3[Payments · Support · Privacy]
    M4[Intelligence · Notifications · Admin]
  end

  API --> PG[(PostgreSQL<br/>schema per module<br/>+ outbox)]
  API --> OS[(Object storage<br/>local disk or S3)]
  API -.verifies tokens.-> KC[Keycloak<br/>pi-staff · pi-customers]
  API -.optional.-> LLM[AI model<br/>any provider]
  API -.optional.-> PAY[Razorpay]
  API -.optional.-> MSG[Email · WhatsApp]
  API -.optional.-> OT[OpenTelemetry<br/>collector]
```

Shared TypeScript packages keep the rules identical everywhere: [`@pi/domain`](packages/domain) (trust model, workflow, report readiness, privacy, comparison) and [`@pi/web-auth`](packages/web-auth) (sign-in and the API client). The [microservices](backend/microservices) implement the same API contract in Java, C#, Python and Node for when the business outgrows one service.

### The paid-inspection loop

```mermaid
flowchart LR
  A[Add a property] --> B[Book + accept terms] --> C[Pay] --> D[Schedule inspector]
  D --> E[Inspect on site<br/>photos sync] --> F[QA review<br/>per finding] --> G[Author + approve report] --> H[Delivered to the customer]
  H --> J[Ask the assistant · compare · Passport]
```

## Apps

| App | Port | For | Highlights |
|---|---|---|---|
| [`frontend/figma`](frontend/figma) | 3000 | Customers | Home, intake, overview dashboard, search, compare, property workspace (report, evidence, documents, costs, Passport, renovation, assistant), help, privacy |
| [`frontend/v0`](frontend/v0) | 3001 | Customers | The same journey in the v0 design direction |
| [`frontend/workforce`](frontend/workforce) | 3002 | Staff | Jobs, schedule, QA, report authoring and print, payments, inspectors, support and disputes, documents, checklists, analytics, settings, privacy requests, audit log, **inspector app** at `/inspector` |
| [`backend/monolith`](backend/monolith) | 8080 | API | 81 operations, OpenAPI contract-tested, audited writes, idempotency, optimistic locking |

## Quick start

Requirements: **Node.js 22+** and **pnpm 10** (`corepack enable`). Docker for the full stack.

**1 · Just look around (sample data, no backend)**

```bash
pnpm install
pnpm dev            # http://localhost:3000 · :3001 · :3002
```

Open the sample report at <http://localhost:3000/properties/PI-IND-2026-000184/report>. The staff app lets you pick a role in the top bar.

**2 · With the API (development sign-in)**

```bash
pnpm --filter @pi/backend-monolith dev                          # API on :8080, in-memory, sample data
NEXT_PUBLIC_API_URL=http://localhost:8080 pnpm dev:workforce    # staff app against the API
```

**3 · Full stack with real sign-in (Docker)**

```bash
export KEYCLOAK_ADMIN_PASSWORD='choose-one'      # never commit it
export BFF_SESSION_SECRET="$(openssl rand -hex 32)" # encrypts the web apps' sign-in cookie
export AUTH_MODE=oidc \
  CUSTOMER_API_URL=http://localhost:8080 CUSTOMER_OIDC_ISSUER=http://localhost:8180/realms/pi-customers \
  WORKFORCE_API_URL=http://localhost:8080 WORKFORCE_OIDC_ISSUER=http://localhost:8181/realms/pi-staff
docker compose -f devops/docker/compose.yaml --profile backend --profile identity up --build
devops/keycloak/create-staff-user.sh you@example.test operations,qa
```

Customers register on the Keycloak page; staff are created by an admin. See [devops/keycloak](devops/keycloak) and [devops](devops) for Kubernetes.

## Everyday commands

| Command | What it does |
|---|---|
| `pnpm dev` · `dev:figma` · `dev:v0` · `dev:workforce` | Run the frontends |
| `pnpm typecheck` | Strict TypeScript for the frontends and shared packages |
| `pnpm test` | Domain rules and API tests (Node's built-in test runner) |
| `pnpm lint` · `pnpm lint:py` | ESLint (TypeScript, React, accessibility, Next.js) · Ruff (Python services) |
| `pnpm build` | Production builds of the frontends |

## Configuration at a glance

Everything external is optional and chosen per deployment with environment variables. Keys never live in the repository.

| Area | Choose with | Options |
|---|---|---|
| Sign-in | `AUTH_MODE` | `oidc` (Keycloak) · `dev-header` (development only) |
| Database | `STORAGE`, `DATABASE_URL` | `memory` · `postgres` |
| Files | `OBJECT_STORAGE_PROVIDER` | `local` disk · `s3` (AWS, R2, MinIO, Spaces, B2…) |
| AI model | `LLM_PROVIDER` | `openai` · `anthropic` · `gemini` · `openai-compatible` (Ollama, vLLM, OpenRouter…) |
| Payments | `PAYMENT_PROVIDER` | `razorpay` · unset = recorded by staff |
| Messages | `NOTIFY_EMAIL_PROVIDER`, `NOTIFY_WHATSAPP_PROVIDER` | Resend · SendGrid · Postmark · WhatsApp Cloud API |
| Telemetry | `OTEL_EXPORTER_OTLP_ENDPOINT` | Any OpenTelemetry backend |

Full list: [backend/monolith/README.md](backend/monolith/README.md).

## Quality and security

Every push runs **CI** (typecheck, tests, builds for every app and service, Docker images, Kubernetes manifests validated with kubeconform, API ⇄ OpenAPI contract test; on pull requests only the jobs the change needs run — see `.github/ci/targets.json` — and pushes to `main` run everything; the **CI result** check sums it up), **Lint** (ESLint and Ruff, zero warnings) and **Security** (CodeQL for TypeScript, Python, Java and C#; gitleaks; dependency audit; dependency review on pull requests). Dependabot proposes grouped weekly updates.

Sign-in follows the backend-for-frontend pattern: each web app's server signs in with Keycloak and keeps the tokens encrypted on the server (in Redis with `REDIS_URL`, ADR-007) or in an encrypted HttpOnly cookie, so browser JavaScript never holds a token. Keycloak signs tokens with a 3072-bit RSA key (RS256), and the API and gateway accept only asymmetric signatures; CI proves both against a real Keycloak.

Privacy is built in (SSOT 59, DPDP Act): consent per purpose with the policy version accepted, a customer data export, and an account-deletion workflow that says what is erased, anonymised and kept.

## Repository

```text
frontend/        figma · v0 · workforce (Next.js 16, React 19)
backend/         monolith (MVP) · microservices (target) · contracts/openapi
packages/        domain (@pi/domain) · web-auth (@pi/web-auth)
devops/          docker · kubernetes (Kustomize) · keycloak realms
docs/            product SSOT · implementation status · design source map · architecture ADRs
reference/       original Figma Make and v0 exports (read-only)
.github/         CI, Lint, Security, Lockfile workflows · Dependabot
```

## Documentation

| Read | For |
|---|---|
| [docs/product/SSOT.md](docs/product/SSOT.md) | Product strategy, architecture and design: the source of truth |
| [docs/product/implementation-status.md](docs/product/implementation-status.md) | What is built and what remains, section by section |
| [docs/design/source-map.md](docs/design/source-map.md) | Where each screen came from |
| [docs/architecture/adr](docs/architecture/adr) | Decision records (monorepo, backend language, workforce app, Keycloak) |
| [AGENTS.md](AGENTS.md) | Rules for anyone, human or AI, changing the code |

## Status

The software for the first paid inspections is in place. What stands between this and a pilot are business decisions (city, prices, an engineer-reviewed checklist, report sign-off, insurance, legal terms) listed in section 2 of the [implementation status](docs/product/implementation-status.md).
