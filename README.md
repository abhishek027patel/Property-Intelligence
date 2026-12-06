# Property Intelligence Platform

Independent, evidence-backed Property Health Reports for resale home buyers in India.

## Repository layout

```text
frontend/
  figma/        Next.js + TypeScript frontend, Figma design direction   → http://localhost:3000
  v0/           Next.js + TypeScript frontend, v0 design direction      → http://localhost:3001
  workforce/    staff app: operations, QA, reports, inspectors, audit   → http://localhost:3002
backend/        Express monolith (MVP) and microservices — see backend/README.md
packages/
  domain/       @pi/domain: shared domain types and rules, with tests
devops/
  docker/       Dockerfile for the frontends + docker compose
  kubernetes/   Kustomize base and local overlay
.github/
  workflows/    CI: typecheck, build, Docker images, Kubernetes manifests
docs/
  product/      SSOT.md — product and architecture source of truth (v2.2)
  design/       source map: where each screen came from, what is next
  architecture/ ADRs (decision records)
reference/
  figma-make/   original Figma Make export (read-only)
  v0/           original v0 export (read-only)
AGENTS.md       rules for coding agents (CLAUDE.md points here)
```

## Run

Requirements: Node.js 22+ and pnpm 10 (`npm install -g pnpm`).

```bash
pnpm install
pnpm dev          # all frontends
pnpm dev:figma    # Figma frontend only (port 3000)
pnpm dev:v0       # v0 frontend only (port 3001)
pnpm dev:workforce  # staff app only (port 3002)
pnpm typecheck
pnpm test
pnpm build
```

With Docker:

```bash
docker compose -f devops/docker/compose.yaml up --build                     # frontends, sample data
docker compose -f devops/docker/compose.yaml --profile backend up --build   # + API (port 8080) and PostgreSQL
```

Staff sign-in with Keycloak (port 8180): see `devops/keycloak/README.md`. To run the workforce app against the API locally:

```bash
pnpm --filter @pi/backend-monolith dev                       # API on :8080, sample data, development sign-in
NEXT_PUBLIC_API_URL=http://localhost:8080 pnpm dev:workforce
```

## What to look at

**Figma frontend (port 3000)**
- `/` — homepage
- `/properties/new` — 6-step property intake
- `/properties/PI-IND-2026-000184/report` — Property Health Report workspace, with Evidence, Documents, Costs, Passport, Transform and Ask PI sections

**Workforce app (port 3002)** — staff only; no sign-in yet, pick the acting role in the top bar
- `/` — dashboard: jobs by status, ready to schedule, QA queue, payments, refunds, inspector load
- `/ops` — job board; `/ops/jobs/JOB-2041` — payment, scheduling, QA per finding, approval, delivery, audit
- `/schedule` — two-week schedule by inspector
- `/reports/JOB-2041` — report authoring with approval checks; print / PDF view
- `/inspectors`, `/audit` — workload and quality signals; audit log with CSV export
- `/inspector` — inspector field app (open on a phone or narrow window); works offline

**v0 frontend (port 3001)**
- `/` — homepage
- `/dashboard`, `/search`, `/compare`, `/login`, `/signup`, `/profile`, `/settings`, `/properties/new`
- `/property/PI-02481` and its sub-pages: `/intelligence`, `/report`, `/evidence`, `/documents`, `/cost`, `/decision`, `/passport`, `/renovation`, `/assistant`

All property data is **sample data**.
