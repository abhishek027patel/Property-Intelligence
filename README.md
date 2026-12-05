# Property Intelligence Platform

Independent, evidence-backed Property Health Reports for resale home buyers in India.

The **main app** is `apps/web`. Two **design samples** (Figma and v0) sit beside it for reference. All are Next.js + TypeScript.

| App | Folder | Port | Source |
|---|---|---|---|
| **Main app** | `apps/web` | http://localhost:3002 | Production codebase, starting from the Figma property workspace |
| Figma sample | `apps/web-figma` | http://localhost:3000 | Figma Make prototype, restructured and cleaned up |
| v0 sample | `apps/web-v0` | http://localhost:3001 | v0 export, minimal changes |

## Run

Requirements: Node.js 22+ and pnpm 10 (`npm install -g pnpm`).

```bash
pnpm install
pnpm dev          # main app (port 3002)
pnpm dev:all      # main app + both samples
pnpm dev:figma    # only the Figma sample (port 3000)
pnpm dev:v0       # only the v0 sample (port 3001)
pnpm typecheck    # Figma sample
pnpm build        # builds both
```

## What to look at

**Main app (port 3002)**
- `/properties/PI-IND-2026-000184/report` — Property Health Report workspace (`/` redirects here for now)

**Figma sample (port 3000)**
- `/` — homepage
- `/properties/new` — 6-step property intake (try typing an address on the homepage first)
- `/properties/PI-IND-2026-000184` — property workspace: Report, Evidence, Documents, Costs, Passport, Transform, Ask PI

**v0 sample (port 3001)**
- `/` — homepage
- `/dashboard`, `/search`, `/compare`, `/login`, `/signup`, `/profile`, `/settings`
- `/properties/new` — intake
- `/property/PI-02481` and its sub-pages: `/intelligence`, `/report`, `/evidence`, `/documents`, `/cost`, `/decision`, `/passport`, `/renovation`, `/assistant`

All property data in both samples is **sample data**.

## Structure

```text
apps/web/             main app (Next.js + TS)
apps/web-figma/       Figma sample (Next.js + TS)
apps/web-v0/          v0 sample (Next.js + TS)
docs/product/SSOT.md  product + architecture source of truth (v2.1)
docs/design/          design source map and sample comparison
reference/figma-make/ original Figma Make export (read-only)
AGENTS.md             rules for coding agents
```
