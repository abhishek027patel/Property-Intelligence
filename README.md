# Property Intelligence Platform

Independent, evidence-backed Property Health Reports for resale home buyers in India.

## Repository layout

```text
frontend/
  figma/        Next.js + TypeScript frontend, Figma design direction   → http://localhost:3000
  v0/           Next.js + TypeScript frontend, v0 design direction      → http://localhost:3001
backend/        backend services (not started — see backend/README.md)
packages/       shared TypeScript packages (none yet)
devops/
  docker/       Dockerfile for both frontends + docker compose
  kubernetes/   Kustomize base and local overlay
.github/
  workflows/    CI: typecheck, build, Docker images, Kubernetes manifests
docs/
  product/      SSOT.md — product and architecture source of truth (v2.1)
  design/       source map: where each screen came from, what is next
  architecture/ ADRs (decision records)
reference/
  figma-make/   original Figma Make export (read-only)
AGENTS.md       rules for coding agents (CLAUDE.md points here)
```

## Run

Requirements: Node.js 22+ and pnpm 10 (`npm install -g pnpm`).

```bash
pnpm install
pnpm dev          # both frontends
pnpm dev:figma    # Figma frontend only (port 3000)
pnpm dev:v0       # v0 frontend only (port 3001)
pnpm typecheck
pnpm test
pnpm build
```

With Docker:

```bash
docker compose -f devops/docker/compose.yaml up --build
```

## What to look at

**Figma frontend (port 3000)**
- `/` — homepage
- `/properties/new` — 6-step property intake
- `/properties/PI-IND-2026-000184/report` — Property Health Report workspace, with Evidence, Documents, Costs, Passport, Transform and Ask PI sections
- `/inspector` — inspector field app (open on a phone or narrow window); works offline
- `/ops` — operations console: job board, scheduling, QA review, delivery (internal; no sign-in yet)

**v0 frontend (port 3001)**
- `/` — homepage
- `/dashboard`, `/search`, `/compare`, `/login`, `/signup`, `/profile`, `/settings`, `/properties/new`
- `/property/PI-02481` and its sub-pages: `/intelligence`, `/report`, `/evidence`, `/documents`, `/cost`, `/decision`, `/passport`, `/renovation`, `/assistant`

All property data is **sample data**.
