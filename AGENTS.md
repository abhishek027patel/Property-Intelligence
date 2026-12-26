# Property Intelligence Platform — Engineering Instructions

## Product context
This repository implements an AI-powered Property Intelligence Platform, initially focused on an independent pre-purchase Property Health Report for Indian resale residential buyers. It is not a property-listing marketplace.

## Source of truth
- Product strategy and scope: `docs/product/SSOT.md` (v2.1). It is large — read only the sections relevant to the task.
- Where each screen came from and what is next: `docs/design/source-map.md`.
- What is done and what remains against the SSOT: `docs/product/implementation-status.md` (update it when you finish a slice).
- Monorepo layout (ADR-001, `docs/architecture/adr/0001-monorepo-structure.md`):
  - `frontend/figma` — customer frontend in the Figma design direction (port 3000). Homepage, intake (creates the property and books an inspection when accounts are configured), My properties (`/account`), property workspace (7 sections; sample property server-rendered, customer reports loaded in the browser with the customer's token).
  - `frontend/workforce` — staff app (port 3002, SSOT 140, ADR-003): dashboard, jobs (`/ops`), schedule, report authoring and print, inspectors, audit log, inspector PWA (`/inspector`). Figma design direction. Per-action permissions in `lib/auth/roles.ts`; the role switcher is a sign-in placeholder.
  - `frontend/v0` — Next.js frontend in the v0 design direction (port 3001).
  - `frontend/partners` — vendor portal (port 3003, SSOT 37) behind its Partner BFF (`/bff`, SSOT 41): registration and the five vendor states, leads, quotes, projects (milestones, invoices, completion, warranty). Figma design direction. Vendors sign in with their own Keycloak (realm `pi-partners`). In the services: `document-service/partners`, own database.
  - `frontend/studio` — the Design Studio (port 3004, SSOT 137): chat first, its own look, customers' own sign-in. Open since 26 Dec 2026; `STUDIO_ENABLED=false` on this app and the API closes it (every page answers 404). Chat messages are read by fixed rules first (`@pi/domain/design-requests`), then by an AI model when it is released (`@pi/domain/ai-design-change`, `backend/monolith/src/modules/design/design-assistant.ts`). The same modules run in `backend/microservices/design-service` (ADR-006): change them in the monolith, and what they need from another part goes through a small interface that `design-service/src/peers.ts` can also answer. Every change goes through `@pi/domain/design-editor`: AI says what, never coordinates; the editor finds the place (beside what it belongs with first: `GOES_WITH`), checks the fit and writes what changed. Quote back what was not done. A property's report enters a design only with the owner's agreement (`@pi/domain/design-report`): measured sizes, never an invented layout; findings are read each time, never stored in the design. Rooms are joined up by the owner (`@pi/domain/design-rooms`); only the rules change rooms, doors and windows, never a model. Parts and cost (`@pi/domain/design-parts`): quantities from the design, prices only from the cost library; a part without a rate has no price, never a guess. Quotes (`@pi/domain/design-quotes`) use the vendors module: a request keeps its own copy of the chosen parts; makers never get the plan, the design, the customer or the estimate. Kitchens and wardrobes (`@pi/domain/design-modules`): `fitOf()` gives what is inside, proposed until the customer changes it; modules always add up to the item's width. Floors and walls (`@pi/domain/design-surfaces`): `surfaceOf()` gives the look, only the customer's choices are stored. One piece's colour or material (`@pi/domain/design-finish`): kept in the customer's words, drawn by `ownColours()`, and what cannot be drawn is said. Lights (`@pi/domain/design-lights`) show a look and are never called an electrical plan. Day, evening and night are ways to look, not part of the design. Products (`@pi/domain/catalog`, staff app `/catalogue`): free or owned sources only (CC0, CC BY, own work, a brand's written permission), published by a person with proof kept; prices are what someone was told, with source and date, hidden after 90 days; results are never promoted. 3D files (`@pi/domain/glb`) are checked by the server from their own bytes and served only through our own address. Real products in the chat (`@pi/domain/design-products`): rules only, never an AI model; offered only when the editor could place them; `product` on an item goes when its size, kind or finish changes. Photos (`@pi/domain/design-photo`) and floor plan pictures (`@pi/domain/design-trace`) are read on the customer's device and never sent or kept: photos give colours only, never sizes; rooms are drawn by the customer over the plan and stay `ESTIMATED`. Photos kept with a design (`@pi/domain/design-images`, `design-images-module.ts`) are the one exception: only after the customer agreed, cleaned by `@pi/domain/image-file` (place, time and device details removed), never sent to an AI service without its own agreement. Photo-quality images (`@pi/domain/design-renders`, `design-renders-module.ts`, `workers/render`) are made by a worker with Blender from the 3D view's own scene; always marked conceptual; the worker never learns whose home it is; the same view is never made twice; a failed image never counts. The start page's story (`@pi/domain/design-story`) shows real messages, the Studio's real answers (a test checks them) and pictures made from them (`pnpm --filter @pi/render-worker start-page`): change one, remake the others (`layers.py` splits each picture so that the furniture in front can move on its own). Speaking (`components/voice.tsx`, `lib/voice.ts`): the browser makes the text, after consent; the sound never reaches us, `@pi/domain/design-speech` tidies the words, and nothing is sent by itself. North is the owner's to say (`north` in the design; a `Wall` letter is a side of the drawing, `compassSide()` maps directions to it).
  - `mobile/inspector` — PI Inspector for Android and iOS (SSOT 141): Expo + React Native. Sign-in (staff realm), assigned jobs, recording the inspection offline with photos, background uploads, job notifications. Sample mode without an API address.
  - `mobile/customer` — Property Intelligence for customers on Android and iOS (SSOT 141.4): sign-in (customers realm), my properties, the report and findings, report PDF, Passport, notifications, account deletion. Uses `@pi/web-auth/customer` for the API.
  - `packages/mobile-kit` (`@pi/mobile-kit`) — what both mobile apps share: sign-in and session, API client, version check, devices, notifications, start-up gate, theme. Share mobile logic here, not by copying between apps. APKs from the "Mobile · Android APK" workflow; Expo versions pinned by the Lockfile workflow (`expo:pin`).
  - `backend/monolith` — Express + TypeScript modular monolith (MVP). `backend/microservices` — polyglot target architecture (ASP.NET gateway, Spring Boot, Django, FastAPI, Node). Both implement `backend/contracts/openapi/`; read `backend/README.md` first.
  - Telemetry: OpenTelemetry in the API (`backend/monolith/src/telemetry.ts`), off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set; vendor-neutral OTLP. Metrics never carry personal data or property ids.
  - Redis (ADR-007, `REDIS_URL`, optional): sessions, request counters and a cache, each behind a port (`session-store.ts`, `rate-limit-store.ts`, `platform/cache.ts`). Only what can be lost: never records, idempotency, audit or money. Cache only public reads, drop the key on every change, and never price a booking from it. Every use must work, or say "try again", when Redis is away.
  - Calls to outside services go through a circuit breaker (`backend/monolith/src/platform/circuit-breaker.ts`). Plan for the microservices: `docs/architecture/microservices-plan.md`. A new table or field in the monolith also needs its place in `backend/microservices/data-move/src/tables.ts` (a test and the rehearsal in CI say so).
  - External integrations stay behind ports. AI model: any provider via `LLM_PROVIDER` (openai, anthropic, gemini, openai-compatible) — never hard-code one vendor. File storage: `OBJECT_STORAGE_PROVIDER` = local disk or s3 (any S3-compatible cloud). Uploads: every file a customer, vendor, inspector or member of staff sends goes through `backend/monolith/src/platform/upload-check.ts` (real kind, checksum, virus check by `MALWARE_SCANNER=clamav`); a scan that did not finish is never "clean". Payments and notifications are not configured yet. Never commit keys.
  - Unused accounts and what is kept of deleted customers: rules in `@pi/domain/accounts`, work in `backend/monolith/src/modules/accounts` (what differs for vendors and staff: `account-kinds.ts`). `backend/microservices/account-service` runs the same module (ADR-006): change it in the monolith; what it asks the rest of the platform is `AccountSource`. Off (`ACCOUNT_LIFECYCLE_ENABLED`). Nothing happens to an account without its e-mail warning; personal details leave the archive only through its `open` operation, which records who and why.
  - Identity: Keycloak (ADR-004), realms in `devops/keycloak/`. The API verifies tokens with `AUTH_MODE=oidc`; `dev-header` is for development and tests only. Permissions per action live in `packages/domain/src/access.ts` — change them there, never per app.
  - The monolith compiles `packages/domain` in (its `src/domain/*.ts` files re-export it). Do not copy rules into the backend.
  - `packages/domain` (`@pi/domain`) — shared domain types and pure rules (trust, inspection, job workflow, report readiness, publishing a report to the customer, inspection → QA hand-off) with tests. Put rules here, not in an app.
  - `packages/web-auth` (`@pi/web-auth`) — sign-in through a backend-for-frontend (each app's `/bff` route; tokens stay on the server, encrypted: in Redis under the cookie's random id with `REDIS_URL` (`session-store.ts`, ADR-007), else in the HttpOnly cookie; never in browser storage) and the API client shared by the web apps.
  - `packages/web-motion` (`@pi/web-motion`) — motion behaviour shared by the customer sites (the navigation bar that hides on scroll, and `./story`: a picture that stays while words scroll past). Styles stay in each app. Motion rules: animate only opacity and transforms, never hide content when motion is off or unsupported, honour reduced motion, no scroll-jacking.
  - `packages/design-3d` (`@pi/design-3d`) — a saved design in 3D (`docs/product/studio-3d-plan.md`). `./scene` works out walls, floors and furniture as plain numbers (tested); `./view` draws them with three.js and is loaded only when 3D is opened. It reads the design and never keeps its own copy. Finishes are drawn from the design in `patterns.ts` (no image files); lamps are worked out per room in `glow.ts`, so light never passes a wall. Items fill exactly the size on the plan; heights the design does not record are usual sizes and the screen says so.
  - `workers/render` (`@pi/render-worker`) — the image worker: asks the API for one job at a time, has Blender draw it (`scene.py` and `detail.py`, GPL, their own program), sends the picture back. `detail.py` makes furniture, appliances and plants as in a photo, always in the design's size and colours; `src/detail.ts` decides, and adds small decoration that the picture says was added. Files in `models/` are CC0 only, each with a line in its README. Read its README before you change how pictures look.
  - `devops/` — Docker, Kubernetes; CI in `.github/workflows/ci.yml`.
- Both customer frontends are developed. Apply product rules in all frontends. Do not copy styles between them; share logic through `packages/`.
- Original exports (read-only, do not edit or import): Figma Make in `reference/figma-make/`, v0 in `reference/v0/`.
- The running code is implementation truth, not proof of product correctness.
- Do not silently change approved business or design decisions. Report conflicts.

## Non-negotiable product semantics
- Property is the central object.
- An approved report is never edited in place: a mistake is reported, QA accepts or rejects it, and a corrected version is published with a note (`packages/domain/src/report-corrections.ts`).
- Important claims must be traceable to evidence.
- Trust is three separate dimensions (`packages/domain/src/trust.ts`): assessment coverage, verification level, issue lifecycle. Never merge them into one status or one score.
- AI-detected is not professionally verified. Not assessed is not passed.
- Confidence is a labelled band (Low / Medium / High) with a basis, not a percentage.
- Estimate is not quote; quote is not actual cost. Show estimates as INR ranges.
- Document extraction or review is not a legal title guarantee.
- AI-generated designs and renders are conceptual. The platform palette applies to its own UI, not to customer designs.
- Illustrative figures must be visibly labelled as sample data (`.sample-tag`).

## Visual system (Figma frontend)
- Figma frontend tokens live in `frontend/figma/app/globals.css` (`@theme` for Tailwind, short aliases in `:root` for ported Figma CSS).
- Pure black canvas `#000000`; surfaces `#050505`, `#0A0A0A`, `#111111`, `#151515`; borders `#222222`, `#2A2A2A`; text `#FFFFFF`, `#A1A1AA`, `#82828B` (muted; was `#71717A`, lightened on 15 Dec 2026 for WCAG AA contrast on every surface — keep `#71717A` only on white, e.g. print); accents blue `#3B82F6`, cyan `#22D3EE`, violet `#8B5CF6`; status green `#22C55E`, orange `#F97316`, red `#EF4444`.
- Never introduce gold, beige, brown, cream, tan, yellow, mustard or champagne in the platform UI.
- Minimum text size 12px; body text 14–16px.
- Fonts are bundled from npm via `@fontsource` (Inter, JetBrains Mono), imported in `app/layout.tsx`. No `next/font/google` (its build-time download fails intermittently in CI) and no runtime font requests.

## Engineering principles
- Inspect the existing code before editing. Keep changes scoped.
- Strict TypeScript. Never set `ignoreBuildErrors`. Avoid `any`. CI fails on type errors in both frontends.
- Use typed sample data behind `lib/services/` (see `frontend/figma/lib/services/property-service.ts`) until a backend exists; never fabricate real findings, credentials or verification.
- Keep zoom enabled; keep focus styles; respect reduced motion.
- Do not add dependencies without a clear need.
- Never commit secrets or real customer data.

## Commands (run from the repository root)
- Install: `pnpm install`
- Development: `pnpm dev` (all frontends), `pnpm dev:inspector-app` / `pnpm dev:customer-app` (Metro for the mobile apps), `pnpm dev:figma` (http://localhost:3000), `pnpm dev:v0` (http://localhost:3001), `pnpm dev:workforce` (http://localhost:3002), `pnpm dev:studio` (http://localhost:3004)
- Typecheck: `pnpm typecheck` (frontends and `@pi/domain`)
- Build: `pnpm build`, `pnpm build:figma`, `pnpm build:v0`, `pnpm build:workforce`
- Docker: `pnpm docker:build`, `pnpm docker:up`
- Tests: `pnpm test` (Node's built-in test runner on `*.test.ts`, no extra dependencies).
- Journeys: `DATABASE_URL=… node journeys/run.mjs` in `e2e/` (empty database): people working through the screens on the real API. Extend it when you add a step to the booking, inspection or report flow.
- Lint: `pnpm lint` (ESLint: TypeScript, React hooks, jsx-a11y, Next.js; CI allows no warnings) and `pnpm lint:py` (Ruff for the Python services).

## Required workflow
1. Read this file and the relevant SSOT sections.
2. State the plan and the files you will change.
3. Implement the smallest complete slice.
4. Run typecheck and build.
5. Review the diff; report what changed, what ran and what remains.
