# Shared packages

TypeScript code used by more than one frontend. Empty for now.

Planned, in order of need:
- `packages/domain` — trust model, property, finding and evidence types (today in `frontend/figma/lib/domain/`).
- `packages/design-tokens` — palette, type scale, spacing (today in `frontend/figma/app/globals.css`).
- `packages/api-client` — typed client for the backend APIs, generated from `backend/contracts/openapi`.

Add a package only when a second app actually imports it.
