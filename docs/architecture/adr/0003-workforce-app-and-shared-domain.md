# ADR-003: Separate workforce app, shared domain package, Expo for mobile

Status: Accepted
Date: 6 December 2026

## Context
SSOT v2.2 §140 adds a staff application (operations, QA, inspector leads, admins) and §141 adds mobile apps. The operations console (`/ops`) and inspector app (`/inspector`) lived inside the customer frontend `frontend/figma`, and the domain types and rules were inside that app.

## Decision
- **`frontend/workforce`** (port 3002) is a separate Next.js app for staff. It holds the operations console, the inspector PWA, report authoring, schedule, inspectors, audit log and dashboard. It follows the Figma design direction only (SSOT 140.6 default).
- Customer frontends (`frontend/figma`, `frontend/v0`) no longer contain staff screens.
- **`packages/domain`** (`@pi/domain`) holds the domain types and pure rules (trust model, inspection completeness, job workflow, report readiness) as TypeScript source with Node tests. Apps consume it through `transpilePackages`.
- Access is per action (`frontend/workforce/lib/auth/roles.ts`, SSOT 140.3). Until an identity provider is chosen the acting role is picked from a switcher — a placeholder, not security. The backend must enforce the same permissions.
- Mobile (SSOT 141): Expo / React Native in `mobile/`, inspector app first, reusing `@pi/domain`. Not started until sign-in and evidence storage are decided.

## Consequences
- Staff screens can be deployed separately, behind an internal ingress or identity proxy, with `noindex`.
- `backend/monolith/src/domain` still has its own copy of the rules; it should import `@pi/domain` next, so the frontend and backend checks cannot drift.
- The inspector app stays a PWA inside the workforce app until the native app exists.
