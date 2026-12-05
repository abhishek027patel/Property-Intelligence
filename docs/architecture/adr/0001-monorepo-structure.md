# ADR-001: Monorepo structure with two frontends

Status: Accepted
Date: 6 December 2026

## Context
The repository will hold frontend, backend and DevOps code. Two frontend design directions exist (Figma and v0), and the product owner wants both developed.

## Decision
- One repository with top-level folders by concern: `frontend/`, `backend/`, `packages/`, `devops/`, `docs/`.
- Two frontends, both Next.js + TypeScript: `frontend/figma` (port 3000) and `frontend/v0` (port 3001).
- pnpm workspaces cover JavaScript/TypeScript code only (`frontend/*`, `packages/*`). Backend code in other languages uses its own tools.
- Shared TypeScript code (domain types, design tokens, API client) goes in `packages/` once both frontends need it.
- One Dockerfile builds either frontend; Kubernetes manifests use Kustomize; CI runs in GitHub Actions.

## Alternatives considered
- Separate repositories per frontend/backend — rejected for now: harder to keep contracts and types in sync with a small team.
- Choosing one frontend now — deferred by the product owner.

## Consequences
- Product rules (trust semantics, palette) must be applied in both frontends. `frontend/figma` currently follows them; `frontend/v0` does not yet (see `docs/design/source-map.md`).
- Moving shared types into `packages/domain` is the next step before the v0 frontend shows real report data.

Related: SSOT 40, 98, 127.3.
