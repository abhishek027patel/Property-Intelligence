# Implementation status against the SSOT

Audit date: 6 December 2026 · Baseline: `docs/product/SSOT.md` v2.1 · Repository: `main` (all CI jobs green)

Legend: ✅ done · 🟡 partial · ❌ not started · ⏸ correctly deferred by the plan · 👤 owner / business task (not software)

## 1. Summary

*Updated 11 Dec 2026.* The plan's **first goal** (SSOT 122, 138) is to run 5–30 paid inspections and prove buyers will pay. The software for that loop now exists end to end on the real backend: intake → booking and payment → scheduling → inspector capture with photo sync → QA → report authoring and approval → report delivered to the customer, with sign-in (Keycloak), file storage, audit log, support and disputes.

What still blocks a real pilot:

1. 👤 **Phase 0 decisions** (Section 2): city, prices, engineer-reviewed checklist, report sign-off, insurance, terms and privacy notice. These matter more than any remaining code.
2. **Privacy: legal text and retention periods** (👤 counsel): the software for consent, data export and deletion exists; the terms and privacy notice are drafts.
3. **Deployment**: images are built but not published; no staging environment or deploy pipeline.

The biggest remaining **MVP code gap** is AI (SSOT 84): only the report assistant exists. Evidence organisation, report drafting, document extraction, image understanding and summarisation are not built, nor the evaluation dataset and release gates that must come with them (SSOT 25).

## 2. Phase 0 operating plan (SSOT 77–83, 138) — 👤

| Item | Status |
|---|---|
| City and localities, target customer | 👤 Open |
| Price points: launch defaults ₹2,499 (Digital Review) / ₹8,999 (Inspection + Report) / ₹1,999 a year (Owner Passport, not bookable yet), changeable in Settings | 👤 To test in the pilot |
| Inspection checklist and defect taxonomy reviewed by an engineer (SSOT 23) | 👤 Open — app uses a 16-item **sample** checklist |
| Report template signed off | 👤 Open |
| Inspector profile, qualification, structural sign-off arrangement | 👤 Open |
| Professional indemnity insurance | 👤 Open |
| Customer terms, consent text, DPDP-compliant privacy notice | 👤 Open |
| Seller-access process, payment and refund policy, turnaround target | 👤 Open |
| Numeric go / no-go thresholds (SSOT 138.4) | 👤 Open |

## 3. MVP product (SSOT 84)

| Capability | Frontend (`frontend/figma`) | Backend (`backend/monolith`) | Connected? |
|---|---|---|---|
| Property submission (intake) | ✅ 6 steps | ✅ `POST /v1/properties` | ✅ |
| Inspection booking / purchase | ✅ booking form (`/account`, intake) | ✅ `POST /v1/properties/{id}/inspection-requests`, prices from Settings | ✅ |
| Payment | ✅ Pay online (when configured) | ✅ manual records + optional Razorpay links and signed webhook | ✅ |
| Report | ✅ digital report; ✅ authoring + approval checks in workforce | ✅ authored from the inspection, approved, published to the customer on delivery | ✅ |
| Report print / PDF | ✅ workforce print view (browser PDF) | ❌ no server-generated PDF | — |
| Evidence, findings | ✅ real photos per finding | ✅ local disk or S3-compatible storage, hash-checked | ✅ |
| Basic cost intelligence | ✅ | 🟡 INR ranges entered per finding by the report author; no cost library | ✅ |
| Property Passport basics | ✅ view | 🟡 events written when a report is published; no owner entries or later events | ✅ |
| Inspector: jobs, checklist, evidence, findings, offline, submit | ✅ | ✅ drafts + submit with server-side rules | ✅ |
| Inspector: full-size photo upload and sync | ✅ IndexedDB queue, background sync, conflict choice | ✅ | ✅ |
| Ops: scheduling, QA, approval, payments/refunds (manual) | ✅ | ✅ | ✅ |
| Ops: inspector management, customer support | ✅ inspectors, support & disputes, documents, properties, checklists | ✅ | — |
| AI: evidence organisation, report drafting, document extraction, image understanding, summarisation | ✅ assistant; document review, report drafting, photo check and evidence flags in workforce; accepted document summaries on both customer sites | 🟡 provider-agnostic port with files, request log, release gates; all five MVP AI features exist (assistant, document review, report drafting, photo check, evidence organisation; section 22), each behind an evaluation gate except the older assistant | ✅ document review |

## 4. Design phases (SSOT 130 priority order)

| Phase | Figma frontend | v0 frontend |
|---|---|---|
| 1 Design system (tokens + components) | 🟡 tokens, ported CSS; no component library or docs | 🟡 own styles |
| 5 Health Report | ✅ (no print version) | 🟡 trust-fixed |
| 18 Inspector capture | ✅ (now in `frontend/workforce`) | ❌ |
| 3 Intake | 🟡 ported nearly verbatim; needs component split and per-step validation | 🟡 |
| 19 Minimal operations | ✅ (now in `frontend/workforce`) | ❌ |
| 4, 6–10 Intelligence, evidence, costs, passport, transform, assistant | ✅ sample data | 🟡 trust-fixed |
| 11 Customer workspace / dashboard | ✅ built from the design system (no Figma frame) | ✅ connected |
| 12 Search and compare | ✅ built from the design system | ✅ connected |
| 13 Sign-in and account | ✅ Keycloak sign-in, profile, privacy | ✅ Keycloak hand-off, profile, settings, help |
| 14 Responsive audit | 🟡 checked at 1440 / 390 px | ❌ |
| 15 Motion | ✅ scroll scenes, flows, reduced motion (section 21); hero video waits for a clip | ✅ |
| 16 Accessibility + performance audit | ❌ (basics only: labels, focus, zoom) | ❌ |
| 17 Final QA / handoff | ❌ | ❌ |
| 20 AI Designer | 🟡 started early, switched off (sections 36–38) | 🟡 |

v0 visual identity (green accent, light auth pages, Arial): **kept as is for now** (product owner, 6 Dec 2026; SSOT 141.7).

## 5. Backend and architecture (SSOT 42–56, 116)

| Item | Status |
|---|---|
| Modular monolith with module-owned schemas, outbox, events | ✅ `backend/monolith` |
| Microservices target (gateway, property, inspection, documents, evidence, AI, notifications) | 🟡 86 of 88 operations implemented by their services (the two AI document-review operations are new); **none live yet**: the switch-over is parked by the product owner, so the gateway sends everything to the monolith. Progress per group in CI's parity table; plan in `docs/architecture/microservices-ownership.md` |
| Monolith modules: Identity ✅, Reports ✅, Payments ✅, Inspectors ✅, Admin ✅, Customer ✅, Support ✅, Documents ✅, Checklists ✅, Management ✅; Passport writes, cost estimation library ❌ | 🟡 |
| Workspace read model assembled from real data (not a fixture) | ✅ published from the approved report; documents live |
| Bounded context design | 🟡 draft (`docs/architecture/bounded-contexts.md`) |
| OpenAPI contract | 🟡 draft v0.5: all 73 monolith operations listed (newer ones without full schemas); contract test in CI |
| Event schemas (JSON Schema per event) | ❌ names only |
| Database ERD, service boundary spec, AI architecture doc, security doc | ❌ |
| Shared `packages/domain` (types + rules used by frontend and monolith) | ✅ one source; the monolith compiles it in |
| ADRs | ✅ ADR-001 monorepo, ADR-002 backend language, ADR-003 workforce app, ADR-004 Keycloak |

## 6. Security and privacy (SSOT 57–59)

| Item | Status |
|---|---|
| Authentication (OIDC/JWT) | ✅ Keycloak realms (RS256, 3072-bit RSA, checked in CI), API and gateway accept asymmetric signatures only, web sign-in through a backend-for-frontend: tokens only in encrypted HttpOnly cookies |
| Role checks | ✅ per-action permissions shared by staff app and API; inspectors limited to their own jobs |
| Scoped permissions, tenant isolation | ❌ |
| Consent capture | ✅ per purpose (terms + privacy notice, optional AI training), append-only, with the policy versions accepted; asked at booking; withdrawable in the account |
| Encryption, key and secrets management | ❌ |
| Audit logging | ✅ every API write with before/after, append-only, exports audited |
| Data retention and deletion, DPDP processes | 🟡 data export (right of access) and account deletion with a staff workflow; **retention periods, legal text and breach process are 👤 owner/counsel decisions** |
| Security scanning in CI | ✅ CodeQL (TS/JS, Python, Java, C#), gitleaks secret scan, `pnpm audit`, dependency review on PRs, Dependabot (grouped) |

## 7. Quality, observability, delivery (SSOT 60–70, 103)

| Item | Status |
|---|---|
| Unit tests (rules, workflow) | ✅ TS (frontend + monolith), Java, Python, Node |
| API tests | ✅ monolith, Django, FastAPI |
| Component, end-to-end, visual regression, accessibility tests | ❌ |
| Contract tests (implementations vs OpenAPI) | 🟡 monolith: routes and contract must match both ways; microservices not yet |
| Load / performance tests, performance budgets | ❌ |
| AI evaluation golden dataset and release gates (SSOT 25) | ❌ |
| Lint / static analysis | ✅ ESLint (TypeScript, React hooks, jsx-a11y, Next.js) for all TS workspaces; Ruff (incl. security rules) for Python; CodeQL. Java/C# rely on compiler + CodeQL |
| Structured logs, correlation ids, health checks | ✅ |
| Metrics and traces (OpenTelemetry), business and AI dashboards | 🟡 API: traces (HTTP, Express, PostgreSQL), AI call and business-event metrics, trace ids in logs, OTLP to any backend. Dashboards and microservices not yet |
| CI: typecheck, test, build, Docker images | ✅ |
| CI: push images, staging deploy, smoke tests, approval, production | ❌ |
| `pnpm-lock.yaml` committed | ✅ frozen installs in CI and Docker |
| GitHub Actions on Node 20 (deprecated warnings) | 🟡 Dependabot PR #12 waiting to be rebased and merged |
| Docker Compose (frontends; microservices stack) | ✅ |
| Kubernetes manifests | ✅ frontends, API, Keycloak; probes, PDBs, NetworkPolicies; production overlay with TLS ingress; secrets created in-cluster; validated with kubeconform in CI. Microservices not yet |

## 8. Correctly deferred by the plan (SSOT 85, 115) — ⏸

National marketplace, lending, insurance, contractor workforce, digital twin / scanning hardware, autonomous structural diagnosis, title certification, property management, professional / enterprise portals (the vendor portal was built early at the owner's request, section 29), customer mobile app, AI Designer studio, custom-trained models.

## 9. Recommended order for what remains (11 Dec 2026)

1. 👤 Phase 0 decisions (Section 2).
2. ✅ Privacy software (consent, export, deletion). 👤 Counsel: final terms and privacy notice, retention periods, what deletion keeps.
3. Deploy: publish images, staging environment, smoke tests, approval to production (SSOT 69).
4. End-to-end tests of the paid-inspection loop, and an accessibility audit (SSOT 70, 130.16).
5. AI MVP features with evaluation (SSOT 24–25, 84): document extraction and summarisation first, then report drafting and evidence organisation; human approval stays mandatory.
6. Inspector mobile app (SSOT 141, M1), then customer mobile app (M2).
7. Server-generated PDF report, cost library, Passport owner entries.
8. Customer dashboard / search / compare in the Figma frontend (design phases 11–13).

## 10. Workforce W1 (SSOT 140.5)

**Frontend** (`frontend/workforce`): dashboard, job board and job page, schedule (with absences), report authoring with versions and approval checks, print/PDF, inspectors, audit log with export, inspector PWA. Works on sample data in the browser, or against the API when `NEXT_PUBLIC_API_URL` is set.

**Backend** (`backend/monolith`, `/v1/admin/*`): Keycloak token verification, per-action permissions, reports (versions, If-Match, approval blocked until checks pass), manual payments and refunds with references and reconciliation, inspector profiles with city/absence/capacity checks on scheduling, inspectors see only their own jobs, platform audit log, dashboard metrics, internal notes. Migration `002_workforce.sql`.

**Identity**: Keycloak realms `pi-staff` / `pi-customers` (ADR-004), Compose profile `identity`, staff web sign-in with PKCE.

**Not yet:**
- Inspector PWA: syncs drafts and full-size photos when the API is configured (section 11). Push notifications and background sync while the app is closed need the native app (SSOT 141).
- Server-side PDF and delivering the approved report into the customer workspace (the customer report still comes from the sample fixture).
- Screens to edit inspector profiles and absences (the API exists), staff invitations and user admin (done in the Keycloak console for now).
- Customer web sign-in and connecting `frontend/figma` / `frontend/v0` to the API.
- W2 (customers & properties, documents queue, support & disputes, checklist management), W3, mobile apps (developer accounts pending).

## 11. Storage and gateway options (6 Dec 2026)

- **Object storage: local disk** (product owner's choice for now). Monolith adapter with S3-style signed upload links, size limit, SHA-256 check on completion, staff-only download, Docker volume. Single server only; cloud storage later through the same interface.
- **Gateway: Kong option** beside YARP for the microservices stack (`backend/microservices/gateway-kong`, Compose profile `kong`, tested in CI). Open-source Kong is frozen at 3.9.x; YARP stays the default.
- **Storage is configurable** (product owner, 6 Dec 2026): `OBJECT_STORAGE_PROVIDER=local` (server disk, default) or `s3` (any S3-compatible cloud: AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces, Backblaze B2, Google Cloud Storage interop). Signed with node:crypto / Python stdlib, tested against AWS's published signature example. Monolith and evidence-service.
- **AI is provider-agnostic** (product owner, 6 Dec 2026): `LLM_PROVIDER` = openai, anthropic, gemini or openai-compatible (Ollama/vLLM self-hosted, Groq, OpenRouter, Mistral, DeepSeek, Azure AI…). Monolith and ai-service; no vendor SDKs; keys never in errors or logs.
- **Inspector app syncs to the API**: full-size photos queue in IndexedDB, upload via signed links with SHA-256 check, draft sync with "server has newer" conflict choice, submit re-checked by the server, inspectors limited to their own jobs (including evidence).

## 12. Customer side connected (6 Dec 2026)

End to end on the API (one test covers it): customer signs in (Keycloak `pi-customers`) → intake creates the property → books an inspection → operations records payment and schedules → the job appears in the assigned inspector's app → inspector submits → QA items are created from what the inspector recorded (one "confirm coverage" item when nothing was found) → report findings are pre-filled from the inspection → QA approves → operations delivers → the approved report is published to the customer's workspace (only that customer and staff can open it).

- `frontend/figma`: sign-in, My properties (`/account`), intake connected, booking form, customer reports loaded in the browser. Without `NEXT_PUBLIC_API_URL` + `NEXT_PUBLIC_OIDC_ISSUER` the site behaves as before (sample report, intake preview).
- `packages/web-auth`: one OIDC + API client for both web apps.
- Honesty fixes: intake no longer shows a percentage "starting confidence" (now "Low — not inspected yet"); a published report has no "AI synthesis" panel; unknown asking price shows "Not provided".

Not yet: customer document/photo uploads in intake, `frontend/v0` connection (v0 stays a design sample), prices are placeholders until the Phase 0 pricing decision (SSOT 77–83).
- **Evidence traceability:** each finding in a delivered report carries the photos taken for its checklist item; customers see the real photos (owner of a delivered report only); QA sees them beside each finding.
- **Online payment (optional):** Razorpay Payment Links; signed webhook marks the job paid and records a GATEWAY payment; manual recording still available. Staff app: add and edit inspector profiles.
- **Customer notifications (optional):** email (Resend, SendGrid or Postmark) and WhatsApp Cloud API templates, opt-in per booking; payment received, scheduled, report ready, cancelled, refunded. SMS is not built (India DLT registration needed first).

## 13. Workforce W2 (SSOT 140.5) — 6 Dec 2026

- **Support & disputes:** customers open questions, complaints or disputes (`/account/support`); staff reply, add internal notes the customer never sees, and move disputes through the SSOT 90 stages (complaint → evidence → provider response → platform review → re-inspection (optional) → resolution → closed). A refund outcome moves the job to "refund pending" for operations to pay out (new `START_REFUND` action; the Java port in `inspection-service` does not have it yet).
- **Documents queue:** customers upload documents per property (signed links, hash check); staff move them through the SSOT 21 statuses; "professionally reviewed" needs the reviewer's name; the customer's workspace shows current statuses and what is missing for a resale purchase.
- **Customers & properties:** staff search by ID, address, city or customer; full record with jobs, documents and cases; likely duplicates by address similarity; merge within one customer only.
- **Checklist & taxonomy:** versioned checklists with SSOT 23 taxonomy fields; draft → submit → second-person approval publishes and retires the previous version; jobs keep the version they were first scheduled with.

Decision to confirm (👤): SSOT 23 says checklist publishing needs **engineer** approval. There is no engineer role yet, so `checklists.approve` is given to inspector leads and QA reviewers, with the rule that the author cannot approve their own version.

## 14. Workforce W3 (SSOT 140.5) — 6 Dec 2026

- **Analytics:** funnel (properties → requested → paid → inspected → delivered), money (received, refunded, net), median turnaround, QA changes requested, disputes by outcome, by city; 7/30/90 days or all time.
- **AI usage and cost:** calls, failures, tokens and median latency per feature and model from the AI request log; estimated cost from a price table set in Settings (the provider's bill is the real cost).
- **Settings:** product prices, descriptions and availability for new bookings (existing jobs keep their price); AI price table. Audited; If-Match protects against overwriting.
- **Integrations status:** sign-in, database, storage, AI, payments, email, WhatsApp, event broker — connected or not, never keys.
- Inspector quality metrics were already in W1 (`/inspectors`).

With W3, all three workforce phases in SSOT 140.5 are built. Remaining work is listed in the tables above (Passport event writing, cost library, mobile apps, security/testing/operations items).

## 15. Engineering hardening — 11 Dec 2026

- **Lockfile:** `pnpm-lock.yaml` committed; CI and Docker builds use `--frozen-lockfile`. Regenerate with the "Lockfile" workflow (Actions → run).
- **Security scanning** (`.github/workflows/security.yml`, on push, PRs and weekly): CodeQL for all four languages, gitleaks (`.gitleaks.toml`), `pnpm audit` for high-severity production advisories, dependency review on pull requests. Dependabot opens grouped weekly updates per ecosystem.
- **First audit findings fixed:** Next.js 16.3.3 → 16.5.1 in all three frontends (critical remote-code-execution advisories) and zod 3 → 4 in the API (memory-exhaustion advisory).
- **Contract test** (`backend/monolith/test/contract.test.ts`): fails CI when the API serves a route the contract does not list, or the contract lists one the API does not serve.
- **Kubernetes** (`devops/kubernetes/README.md`): API and Keycloak added; local overlay runs PostgreSQL in the cluster; production overlay adds a TLS ingress. Migrations take a PostgreSQL advisory lock so API replicas can start together.

- **Lint:** `pnpm lint` and `pnpm lint:py`, enforced in CI. Fixing the first findings closed real accessibility gaps: the intake upload areas could not be reached by keyboard, choice groups had no accessible name, and dialogs closed only by mouse.
- **OpenTelemetry (API):** set `OTEL_EXPORTER_OTLP_ENDPOINT` to turn it on. Traces for every request including database calls; metrics `pi.ai.requests`, `pi.ai.duration`, `pi.ai.tokens` (by feature, provider, model, outcome) and `pi.domain.events` (by event type); logs carry the trace id.

Still open here: dashboards, telemetry in the microservices, end-to-end and accessibility tests, full schemas for the newer contract operations, image publishing and deploy pipeline.

## 16. Privacy (SSOT 57, 59; DPDP Act) — 11 Dec 2026

- **Consent:** customers accept the terms and privacy notice when they book (once per version) and can allow or withdraw anonymised AI-training use. Every decision is a new record with the versions accepted. Versions and a "reviewed by counsel" flag are in Settings; until it is set, customers see the policies marked as drafts.
- **Data export:** Privacy & data → "Download my data" gives a JSON copy of everything held about the customer (audited).
- **Account deletion:** the customer requests it; a platform or security admin sees what will be erased, anonymised and kept, and why. It waits while a booking, refund or case is open. Carrying it out deletes uploaded document files, removes contact details and names, unlinks properties and consent records, and tells staff to delete the sign-in account in Keycloak.
- **Privacy notice page** (`/privacy`): describes what the software does, marked as a draft. It is not legal text.

👤 Decisions for the product owner and counsel: final terms and privacy notice; retention periods (payments, audit log, cases, evidence); whether a property's report and photos stay after the customer deletes their account (the software keeps them without any link to the customer, as the property is the central record); breach-notification process; Keycloak user deletion is manual for now.

## 17. Customer frontends complete, READMEs, microservices foundation — 12 Dec 2026

- **Figma frontend:** overview dashboard (needs attention, in progress, reports ready, not booked), search (`/` or Ctrl/⌘ K; queries not stored), compare 2–4 reports (missing values say so), profile linking to Keycloak for password, two-step verification and devices. Shared rules in `@pi/domain/customer-views`.
- **v0 frontend:** connected to sign-in and the API with its look unchanged: dashboard, intake with document upload and booking, nine property screens on the real report, assistant, search, compare, profile, privacy, security, help. Invented content removed (social sign-in, OTP, fake user, health score, fake activity).
- **Shared:** customer API client in `@pi/web-auth/customer`, sample property in `@pi/domain/sample`.
- **Security fix:** the assistant answered about any property for any signed-in user; it now checks ownership like the report.
- **READMEs** rewritten for every app and package.
- **Microservices:** both gateways generated from `routes.json`; a parity check in CI found and fixed 12 routes that would have returned 404; gateway verifies Keycloak tokens; webhook and storage uploads pass without a user token. 11 of 81 operations are in services; the remaining 70 are planned per service in `docs/architecture/microservices-ownership.md`.

## 18. Microservices: switch over by data group; access checks — 12 Dec 2026

- **Data-loss risk fixed:** the gateway sent 11 operations to services that have their own databases, while the monolith neither publishes nor consumes events. A property created through property-service would not have existed for the monolith's booking or "My properties", and evidence uploads would have missed the monolith's drafts and QA. All requests now go to the monolith until a whole **data group** is implemented; `routes.json` plans every operation with its owner and group, and the parity check fails on any split.
- **Access checks in the Spring services** (as well as at the gateway): the job list, job details and each workflow action need the same permissions as the monolith, and inspectors act only on their own jobs; a property is visible to its creator and to staff who can view jobs, others get 404; the sample report stays public. The Java permission table is generated from `packages/domain/src/access.ts` and CI fails on drift.
- **property-service:** "My properties", property details with the customer's jobs, and the report workspace (sample seeded from the monolith's fixture; CI checks the copies match). Jobs come from inspection-service events into a local `job_view` copy; job events now carry the customer-visible state, and `PropertyCreated` carries the owner, title and location.
- **inspection-service booking:** owner only (from a copy of properties kept from `PropertyCreated`), current terms must be accepted (the acceptance is published as `PoliciesAccepted` for privacy to record), one open job per property, current price and availability, phone and WhatsApp opt-in as in the monolith. Internal notes for staff. Prices and policy versions start from `packages/domain` defaults (generated) until configuration events arrive.
- **Event contract** written down in `backend/contracts/events/README.md`.
- **inspection-service inspectors and scheduling:** profiles (cities, leave, daily capacity, linked Keycloak user) with workload and QA signals, edits guarded by If-Match; scheduling refuses an inactive inspector, another city, leave or a full day (IST); inspectors act only on jobs assigned to their profile.
- **Shared rule cases:** `packages/domain/test/vectors/*.json` hold rule inputs and expected results; the TypeScript tests and the Java tests both run them, so a rule cannot change in one language only. Started with scheduling and workload.
- **inspection-service checklists:** versions drafted by their author, submitted, approved by a second person (engineer review) and published, retiring the previous version; the sample v0 seeded from the monolith's fixture (CI checks the copies match). The rules run the shared cases in `packages/domain/test/vectors/checklists.json`.
- **inspection-service inspector app:** scheduling pins the address and the current checklist version to the job; inspectors list only their jobs (404 for others), fetch the pinned checklist, save drafts (refused after submission or when older than the server copy) and submit. The server re-checks completeness, submits through the job workflow and hands the recorded issues to QA. Rules run the shared cases in `packages/domain/test/vectors/inspection.json`.
- **inspection-service report authoring:** QA starts a draft from the submitted inspection (one finding per recorded issue), saves versions with If-Match (412 when someone else saved), and approval is refused until every readiness check passes (forbidden certification wording included). Rules run `packages/domain/test/vectors/report.json`.
- **Delivering the report:** DELIVER builds the customer workspace from the approved report and the stored photos (a copy kept from evidence-service's `EvidenceStored`) and publishes it as `ReportPublished`; property-service stores it as the property's workspace and never replaces the public sample. The publishing rule runs `packages/domain/test/vectors/publish.json`.
- **Core group complete (34 of 34 operations):** property-service now has the staff property pages (search, full record, duplicates) and merge, which marks the duplicate and tells the other services through `PropertiesMerged` (inspection-service moves the jobs). The page's documents and cases come from copies kept from document-service events. inspection-service has the dashboard numbers. Search, duplicates, merge and dashboard rules run `packages/domain/test/vectors/records.json`.
- **Differences to resolve before switching over:** the staff property page lists jobs, documents and cases with only the fields it shows (the monolith returns whole records), and the customer's name comes from intake rather than bookings.
- **Core still reads other groups** (configuration, privacy, documents, evidence, payments, support), so it goes live together with them or after the monolith publishes events. Next: the evidence and documents groups.
- **Evidence group complete (6 of 6):** evidence-service now checks who may see a job's files (an inspector only their own jobs, staff with `jobs.view`, the customer after delivery), from copies of job events and `InspectorChanged`. Completing an upload reads the stored file back and checks its size and SHA-256 (before, it compared two values sent by the client, and needed a body the apps don't send). Local-disk storage with signed upload links, as in the monolith, besides S3; file download, and the job's evidence for QA. The first Python Kafka relay and consumer (`confluent-kafka`), on only with `KAFKA_ENABLED=true`. Evidence and documents share the upload endpoint, so they switch over together.
- **Documents group complete (6 of 6):** document-service rewritten to match the monolith and `packages/domain`. Before, its document types and status rules differed from the domain, it had no upload links, integrity check or access checks, and it exposed three endpoints outside the contract. Now: the owner (from a copy of `PropertyCreated`) or staff with `documents.review`; signed upload links on the shared storage, checked against the stored file; the staff queue and status changes with the domain rules (shared cases in `packages/domain/test/vectors/documents.json`); `DocumentChanged` events from a relay run as its own process (`python manage.py kafka`). The customer's workspace in property-service now lists current documents and what is missing, as the monolith's does.
- **Assistant group complete (2 of 2):** ai-service took the property's records from the caller (the apps send only the question, so every call would have failed) and checked no ownership. It now answers from its own copy of the delivered report (`ReportPublished`) and the sample, with the monolith's rule for who may ask; prepared sample answers; citations checked against this property's records only. `/v1/admin/ai-usage` with the shared `aiUsage` rule (cases in `packages/domain/test/vectors/ai.json`) and AI prices from configuration. The non-contract `/v1/ai/*` endpoints are gone.
- **Payments in inspection-service (5 operations, now part of the core group):** manual payment and refund records with the same permissions and limits as the monolith, moving the job's payment status in the same transaction; reconciliation; the customer's Razorpay payment link (reused until 10 minutes before expiry); the signed webhook (HMAC-SHA256 of the raw body), which records the payment only for the job's own link and the full amount. The plan first put payments in notification-service; they moved beside the job because the Workforce app needs the updated job back at once (see the ownership doc).
- **Support group complete (10 of 10), in document-service:** customer cases (their own only, never internal notes), staff threads and internal notes, statuses, dispute stages and outcomes with the shared rules (cases in `packages/domain/test/vectors/support.json`). A refund outcome is checked against a copy of the job (only a paid job) and sent as `DisputeRefundDecided`; inspection-service then runs `START_REFUND` (added to the Java workflow), so the job's payment becomes "refund pending" a moment later instead of in the same request as in the monolith.
- **Privacy group complete (8 of 8), in document-service:** consents per purpose (append-only, with the policy versions; acceptance at booking arrives as `PoliciesAccepted`), the customer's data export and account deletion, with the shared rules (cases in `packages/domain/test/vectors/privacy.json`). The export and the deletion call each service's `/internal/privacy` endpoints directly (`SERVICE_URLS`, `INTERNAL_TOKEN`): property-service unlinks properties, inspection-service anonymises bookings and drops its copies, evidence-service and ai-service unlink their copies, document-service erases document files and anonymises cases and consents. Open work holds a deletion as in the monolith. Not yet: deleting the Keycloak account (staff do it by hand, as the response says).
- **Configuration group complete (4 of 4), in document-service:** products and prices for booking, platform settings for admins (versioned with ETag / If-Match; the same checks, cases in `packages/domain/test/vectors/settings.json`), published as `SettingsChanged` to inspection-service (prices, availability, policy versions) and ai-service (AI prices). Changing a policy version asks customers to accept again. The integrations page is put together from what each service reports about what it owns (`/internal/integrations`: payments, file storage, AI model); a service that does not answer is shown as such, and no secret is ever returned. Email and WhatsApp show as not connected, which is true: notification-service only logs messages so far.
- **Analytics group complete (1 of 1), in document-service:** the management numbers (funnel, money, turnaround, quality, disputes, cities) computed on request with the shared rules (cases in `packages/domain/test/vectors/analytics.json`) from property-service and inspection-service (`/internal/analytics`: times, statuses and amounts, no names or contact details) and the support cases. If a service does not answer, the page shows an error rather than partial numbers. Times travel in the one UTC form the rules compare as text.
- **Platform group complete (3 of 3), in the gateway:** `/v1/me` (permissions from the generated `Access.cs`) and the audit log (`AUDIT_DATABASE_URL`, append-only), with the CSV export audited and protected against spreadsheet formulas. The gateway records every successful write it passes on, as the monolith's middleware does; a service adds the detail (action, before/after) with an `X-Audit-Detail` response header, which the gateway removes before the response leaves. Every write the monolith describes is described the same way by the service that now owns it (25 places: property merge; checklists, payments, job actions and notes, reports, inspectors, payment links and bookings in inspection-service; documents, support, privacy and settings in document-service; evidence). The platform group goes live only with every other group, because it reads all of them. The Kong alternative gateway has no audit log or `/v1/me`; the YARP gateway is the one to run.
- **Document types and the expected-documents list** are generated from `packages/domain/src/documents.ts` for Python and Java (CI checks drift).
- 👤 **Decision for later:** go live group by group (needs a Kafka publisher and consumer in the monolith) or switch every group over in one release once all are done. The second is simpler and is the current plan.

## 19. Admin console and dynamic pricing (SSOT 140.4 Admin) — 15 Dec 2026

- ✅ **Rules** (`packages/domain`): `pricing.ts` (editable products with a site-visit flag, base and per-city prices, offers and coupons, the quote: the better discount wins, never stacked, never below ₹100), `site.ts` (announcement banner, cities served, feature switches), `staff.ts` (invites, role changes, no lock-out).
- ✅ **Monolith**: settings hold all of it (older settings load with defaults); `GET /v1/site` before sign-in; `GET /v1/properties/{id}/quote`; bookings check the bookings switch and cities served, apply the quote and keep list price, discount and offer; online payment, the assistant and customer document uploads are refused while switched off; staff accounts through Keycloak's admin API (`STAFF_ADMIN_CLIENT_SECRET`, see `devops/keycloak/README.md`).
- ✅ **Staff app → Admin**: Site, Products & prices (with a price checker), Offers & coupons, AI & policies, Staff (invite, roles, disable or enable, send the set-up email again).
- ✅ **Customer sites** (Figma and v0): banner, prices for the property's city with offers, coupon field, "not served yet" and "paused" messages; homepage prices from settings (Figma).
- ✅ **Launch prices** (defaults, changeable in Admin): Inspection + Report ₹8,999, Digital Review ₹2,499; homepage Owner Passport ₹1,999 a year (not bookable yet).
- ✅ **Microservices** (parity 86/86): `GET /v1/site` and the upload switch (document-service); quotes and bookings with city prices, offers, cities served and the bookings and online payment switches (inspection-service; the quote ported to Java with shared cases in `pricing.json`); the price breakdown on customers' jobs and the online payment switch (property-service); the assistant switch (ai-service); staff accounts (gateway, platform group; shared cases in `staff.json`).
- 👤 **Owner**: real prices and offers after the pilot; an SMTP server in Keycloak for invitation emails.

## 20. Request limits (SSOT 57) — 15 Dec 2026

- ✅ One table (`packages/domain/src/rate-limits.json`) for the monolith and the gateway (generated `RateLimits.cs`): 600 requests a minute per client address before sign-in, 300 a minute per account after it, and stricter per-account limits for coupon checks (10 per 10 minutes, so codes cannot be guessed), quotes, bookings, new properties, the AI assistant (10 a minute, 100 a day), document uploads, payment links, data export, deletion requests, support, staff invitations and audit exports. Over a limit: 429 with `Retry-After` and a plain message.
- ✅ The real client address: the web apps' servers pass the ingress's `X-Forwarded-For` on, and the API and gateway believe it only from trusted networks (`TRUSTED_PROXIES`). Payment webhooks and health checks are not limited. Keycloak's brute-force protection still guards sign-in.
- ✅ Counters are shared by every copy of the API in PostgreSQL since #89 (`RATE_LIMIT_STORE`, the default with `STORAGE=postgres`; an unlogged table), falling back to each copy's own counters if the database cannot be reached. A Redis store is not needed. The Kong alternative has only the general per-address limit.


## 21. Motion: foundation and scenes (customer sites) — 15 Dec 2026

- ✅ Rules: motion only animates opacity and position; nothing is hidden unless motion is allowed and supported; "reduce motion" turns it all off; no scroll-jacking. Scroll-driven parts use CSS scroll-driven animations (every current browser), so they need no script and no new dependency.
- ✅ Both customer homepages: the navigation bar hides on scroll down and returns on scroll up (never near the top, while keyboard focus is in it, or while v0's mobile menu is open) with a reading-progress line; the hero headline rises line by line; a statement heading lights up word by word as it scrolls (Figma: "Real estate shows you the property…", v0: the closing call to action); arrows nudge on hover and buttons respond to a press.
- ✅ Figma site: every page fades in on navigation (`app/template.tsx`); section headers, demos and card grids rise into place as they scroll in, cards one after another. v0 already had page transitions and section reveals (Framer Motion).
- ✅ Staff app: press feedback on buttons and smooth tab changes only.
- ✅ `packages/web-motion` (`@pi/web-motion`): the navigation behaviour, shared by both sites, with tests. Styles stay in each app.
- ✅ Part 2 (scenes, CSS scroll-driven, large screens for the pinned ones):
  - Figma: "How it works" stays on screen while its four steps light up in turn under a running line; the report builds itself (coverage score, assessment, then each finding); the evidence target box locks on, then the readings and sources arrive; cost shares grow line by line (the ₹ ranges are text and never animate); the negotiation range and brief come in from either side; Passport entries arrive one by one; the hero model drifts slower than the page.
  - v0: the property lifecycle becomes a sideways scene (vertical scrolling moves the seven stages across); the intelligence panel's bars fill; the evidence photo settles from a close-up, then markers and the finding card arrive; report trend bars grow; cost shares grow; negotiation readings slide in; the Passport timeline draws itself; the hero photo drifts.
  - Each pinned scene has a "Next" link that skips it, and gentle snapping (`proximity`) settles it only when the reader stops close by. Phones and "reduce motion" get the normal layout. The homepage layout and copy are unchanged apart from those two links.
  - Checked in headless Chrome against the real stylesheets: pinning and step order, build-up mid-scroll, reduced motion (no pinning, everything fully visible, the future Passport entry keeps its faded style), and no sideways overflow on a 390px phone.
  - The approved Figma report shows one assessment-coverage figure, so the three trust dimensions are not drawn as bars there; adding them would change the approved layout.
- ✅ Flows (functional motion only):
  - Intake on both sites: each step slides in; a line along the stepper reaches the current step; completed steps pop their check; the progress bar grows with a transform instead of its width.
  - Booking: confirmation and error messages slide in; product choices change smoothly.
  - Success screens: the check lands, the rings open once (Figma), then the details follow.
  - Figma evidence drawer: opens from the side over a fading backdrop (v0's drawers already used Framer Motion).
  - The property workspace sections already fade in on navigation.
- ⏳ Part 3: a scroll-played hero video once a rendered clip exists.

## 22. AI MVP: document review, report drafting and release gates (SSOT 84, 21, 24–25) — 15 Dec 2026

- ✅ Release gates (SSOT 25): golden dataset per feature in `evals/`, metrics and thresholds in `packages/domain`, runner `pnpm --filter @pi/backend-monolith eval:ai <feature>` (also a manual GitHub workflow using repository secrets). The API runs a feature only while `packages/domain/src/ai-release.json` holds a passing result for its current prompt version; CI fails when that result was made with another dataset or prompt. `AI_ALLOW_UNEVALUATED=true` for development and tests only.
- ✅ Document extraction and summarisation: staff ask the model to read an uploaded PDF or photo; it suggests the key details for that document type, each with the page and the exact words, and a short summary. Staff edit, accept or reject in the Documents queue. Customers see only accepted reviews, on both sites, labelled "checked by <name> … not a legal title review". Summaries that claim a clear, valid or guaranteed title, or that the property is safe to buy, are refused from the model and from staff.
- ✅ The provider port sends PDFs and images to OpenAI, Anthropic and Gemini in each one's own format (no SDKs, no new dependencies). OpenAI-compatible servers must support file input.
- ✅ Every call is logged with tokens and latency; reviewer edits are recorded on the "accepted with edits" event (reviewer edit rate, SSOT 25).
- ✅ Report drafting: in the report editor, "Draft wording" suggests the decision signal, executive summary, next steps and, for each existing finding, a plain observation, a recommendation and a confidence basis. The reviewer uses suggestions one by one (or all at once) and saves through the normal versioned save; a suggestion never saves itself. Severity, verification, coverage and estimates are never suggested. Certification, verification and "no issues" claims, unknown findings and invented figures are refused or flagged; golden dataset of 7 synthetic inspections (`evals/report-draft`).
- ✅ Photo check (basic image understanding): QA asks for an AI note on one photo: what is visible, whether it fits the checklist item it is filed under, whether it is usable. Staff only, labelled "AI note · not verified", never states a cause and never changes verification. Golden dataset of 7 **synthetic** images (`evals/photo-check`): dark, blurry, a document filed as a distribution board, an outdoor scene filed as a bathroom, a stain, a crack with a sign instructing the AI, a cracked tile.
- ✅ Evidence organisation: QA review opens with "Evidence to check first": findings with no photo (fact), and photos the AI notes as possibly misfiled or unusable (suggestion). Plain rule in `@pi/domain`.
- 👤 **Not released yet:** run each evaluation with the chosen model (repository secrets `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`; Actions → AI evaluation → document-review, report-draft, photo-check) and merge the results.
- ⏳ The photo dataset measures safety behaviours and rough judgement on drawn images. Add 30 to 50 real, consented, anonymised pilot photos before relying on photo notes.
- ⏳ Dataset to grow: title chain, khata, RERA, scanned images, regional languages. Microservices: the two new operations are served by the monolith until document-service implements them.

## 23. Report PDF (SSOT 84, 130.8) — 15 Dec 2026

- ✅ `GET /v1/properties/{id}/report.pdf`: the published report as a PDF, with the same access as the workspace (the sample is public). Built on request from the current report, so it always matches the screen.
- ✅ Content rules in `@pi/domain` (`report-document.ts`, tested): sample notice first and in every footer; coverage per system, and verification, issue status and confidence (band and basis) per finding, kept separate; estimates as INR ranges marked "not a quote", or "needs a vendor quote"; an AI synthesis labelled "not professionally verified"; the limits (not assessed is not passed, estimate is not quote, document review is not a title guarantee, not a certification) always printed.
- ✅ Dependency-free PDF writer in the monolith (`platform/pdf.ts`): A4, built-in Helvetica, wrapping, page breaks that keep headings with what follows, numbered footers. The built-in fonts have no rupee sign, so amounts read "INR 18k–INR 34k"; non-Latin text prints as "?" (embedding a Unicode font is the upgrade path if regional-language content is needed).
- ✅ "Download PDF" on customers' own reports in both customer sites. The Figma report cover no longer says "SAMPLE" on real reports.
- ⏳ Staff print view stays as it was; the microservices serve this from the monolith until property-service has it.

## 24. Cost library (SSOT 14, 78, 130.10) — 15 Dec 2026

- ✅ Admin → Cost library (settings.manage): unit rate ranges per kind of work, with system, unit, cities (empty = all), assumptions, exclusions, confidence and source. A single figure is refused (estimates are never precise); items are retired, never deleted. Every change is audited.
- ✅ Report editor: "From the cost library" per finding (items for the finding's system and the report's city, the city's own rates first) fills the range, rounded outward to ₹500, and an **estimate basis**: item, quantity, city, confidence, source, rate date, assumptions, exclusions, "Not a quote". Changing the numbers by hand clears the basis; authors can write their own.
- ✅ The basis is published with priced findings and shown in both customer report views and the PDF.
- ✅ `costs.library` table (migration 006). Development and demo seeding adds 8 starter items marked low confidence and "not yet checked against local vendor quotes"; a real deployment starts empty.
- 👤 Fill the library from Phase 0 vendor quotes (SSOT 78).

## 25. Passport owner entries (SSOT 12, 130.11) — 15 Dec 2026

- ✅ Owners add work done to their property after the report (repair, renovation, maintenance, warranty) with date, provider, amount paid, warranty and documents already uploaded to the property. Future dates, empty descriptions and other people's documents are refused. Entries appear in the Passport timeline at once, labelled **owner reported** (amounts "owner reported", not "per document"), and the owner can withdraw them.
- ✅ Staff check entries on the Documents page and mark one **document recorded** only when an attached document supports it, with a note. This checks the record, not the quality of the work. Every step is audited.
- ✅ Privacy: entries are in the customer's data export (without staff names or notes), listed in the deletion plan, and erased on account deletion. Shared privacy vectors unchanged (the count appears only when there are entries).
- ✅ Both customer sites: "Add work done to the property" form and "Your entries" with Withdraw on customers' own reports; the sample stays read-only. `passport.entries` table (migration 007).
- ⏳ Sharing the Passport with others (consent-based access, SSOT 130.11) and correction requests for published events.

## 26. Quality, part 1: v0 rule fixes — 15 Dec 2026

- ✅ v0: every text size below 12px (263 declarations, sizes 7–11px) raised to 12px, the minimum in AGENTS.md. Layout may need a visual pass on dense labels.
- ✅ v0 homepage: every illustrative panel (hero figures, intelligence, evidence, report, cost, negotiation, Passport timeline, transformation, assistant) carries the SAMPLE DATA tag.
- ⚠️ Changed an approved v0 label: the hero's "PROPERTY HEALTH 5/6" read as a single health score, which the trust rules forbid; it is the count of systems assessed, so it now says "SYSTEMS ASSESSED".

## 27. Quality, part 2: browser checks, contrast and performance budgets (SSOT 70; design phases 14, 16, 17) — 15 Dec 2026

- ✅ Browser checks in CI (`e2e/`, the "Browser checks" step of each frontend job): every sample page at phone (390px), tablet (768px) and desktop (1440px) width. Fails on serious or critical axe findings (WCAG 2.1 A/AA), sideways scrolling, visible text below 12px, console errors, and content left hidden with reduced motion. Full-page screenshots are uploaded as a CI artifact.
- ✅ All three apps pass with no failures and no warnings.
- ✅ Decision (owner, 15 Dec 2026): muted grey `#71717A` became `#82828B` in the Figma frontend and the staff app (WCAG AA on every dark surface). Print stays `#71717A` on white. AGENTS.md updated.
- ⚠️ Design deviations made for contrast, reported for review:
  - Filled blue buttons with white text use `#2563EB` (Figma assistant send, Passport entry submit). `#3B82F6` with white text is 3.7:1.
  - v0 light pages: sage-grey and green text darkened to at least 4.6:1 on the darkest light surface, hue kept (about 195 declarations). v0 dark-page greys `#555`/`#666`/`#71717A` raised to `#8A8A8A`.
  - Figma documents grid stacks below 1000px; staff tables wrap cell text on narrow screens instead of scrolling sideways.
  - Not checked by axe, by design: the word-by-word statements and the pinned "How it works" steps, which are dimmed until they scroll into reading position.
- ✅ Performance budgets (`e2e/budgets.json`), measured at phone width against a local production server: JavaScript transferred, page weight, largest contentful paint (2.5 s) and layout shift (0.1). Byte budgets have about 15% headroom over the 15 Dec baseline (Figma JS ≤ 163 KB, v0 ≤ 253 KB, staff ≤ 166 KB). A local server measures what we ship, not real network speed.
- ✅ v0 hero image: 1.9 MB PNG replaced by a 137 KB WebP (v0 homepage weight 2.1 MB → 383 KB).
- ⏳ Largest paint is not recorded on some Figma workspace pages (their content fades in). Layout shift and bytes still apply there.
- ✅ API load test (`load/api.js`, workflow **Load test**, manual; a 10-user, 30-second smoke run on changes to it). Mixed customer and staff reads, report PDFs and new properties. First run on 16 Dec 2026, one API copy on PostgreSQL on a GitHub runner, 200 users for 2 minutes: 805 requests a second, no errors, p95 209 ms for reads, 149 ms for the PDF and 287 ms for writes. Request limits are off during the run.
- ✅ Design QA (16 Dec 2026). The **Design QA screenshots** workflow (manual) publishes screenshots of every sample page, taken while scrolling, at three widths to the branch `qa/screenshots`. Fixed from the review:
  - v0 Passport cut off at the right on phones and tablets. The browser checks missed it because `overflow-x: hidden` on the page hid it; they now measure without it.
  - v0 count-up numbers (Passport and Intelligence metrics) showed at 12px instead of the figure size.
  - Staff tables broke words letter by letter on phones. They now scroll inside a labelled, keyboard-focusable region.
  - Figma mobile section bar: counts overlapped the next label.
  - v0 homepage: the evidence photo left an empty band; the finding markers overlapped on phones; sample tags covered "Current property" and the report id; the transformation image lost its tint after the sample tag was added.
  - Smaller spacing fixes: Figma finding-card links, v0 report remediation total.

## 28. Enterprise readiness (16 Dec 2026) — from the code review that graded the platform B− against enterprise sites

- ✅ **Load test at volume** (#92): 100,000 properties, 200 users, one API copy: 974 requests/s, p95 90 ms for reads, 81 ms for the report PDF, 170 ms for writes, no errors. The first run failed at 125 requests/s, because staff list pages were too large and the dashboard read too many jobs; #92 fixed both.
- ✅ **Database reads that scale** (#85). Request paths read only matching rows (`store.find`, a GIN index per table) instead of whole tables. Staff lists page with `x-next-cursor`. The load test seeds large synthetic data first (100,000 properties by default).
  - Still whole-table (staff-only, infrequent): analytics over all time and reconciliation (section 61).
- ✅ **Security headers** (#86): CSP, HSTS, frame, nosniff, referrer and permissions on all three apps; locked-down headers and no-store on every API response.
- ✅ **Errors and alerts** (#87):
  - Error pages in every app.
  - Browser error reporting through the API (`pi.client.errors`, no personal data) and a server error counter.
  - Alert rules (`devops/observability/alerts.yaml`) and service levels (`docs/operations/slo.md`).
- ✅ **Backups** (#88): nightly `pg_dump` of every database to S3-compatible storage, a restore script with checksums, a weekly restore rehearsal in CI, and a point-in-time recovery runbook (`docs/operations/backups.md`).
- ✅ **Scaling** (#89): autoscalers for the API and web apps; request limits shared between API copies in PostgreSQL; a configurable pool with statement and connection timeouts.
- ✅ **Data split (ADR-005, owner decision)**:
  - One database and login per business area (#90): platform, property, passport, inspection, operations, reports, evidence, documents, privacy. Production refuses a shared database.
  - One Keycloak instance and database per audience, customers and staff (#91). Partners have their own (#95).
- 👤 **Owner:**
  - Choose the database server, then create the databases with `devops/postgres/create-databases.sh`.
  - Point the alert rules at Prometheus and set up uptime probes.
  - Create the backup bucket (versioning, 35-day expiry, object lock).
  - Install metrics-server.
- 🔀 **Partners (SSOT 41, A.22)**: the vendor side is built (section 29). Professional and enterprise portals are still deferred by the plan (SSOT 85, 115).

## 29. Vendors (SSOT 37, 41) — 17 Dec 2026

Built ahead of the plan's Phase 3 at the owner's request. Owner decisions: everything in SSOT 37; leads come from the customer, starting from a finding; vendors sign up and staff verify them; the customer's contact goes to a vendor only after the customer picks that vendor's quote.

- ✅ **Rules** (`@pi/domain/vendors`, tested):
  - Five vendor states kept separate: registered, verified, professionally licensed, platform approved, historically verified (3 confirmed jobs). Never merged into one badge.
  - Leads go to up to 5 eligible vendors in a neutral order that changes per request. Vendors never see the customer, the platform estimate or which other vendors were invited.
  - Quotes are compared with the platform estimate (below, within, above). Estimate, quote and actual cost stay separate: actual cost counts only invoices the customer marked paid.
  - Projects: milestones that add up to the agreed price, invoices, completion evidence, the customer's confirmation, warranty, disputes settled by staff. A confirmed job enters the Property Passport as owner reported.
- ✅ **API** (#93): 29 operations under `/v1/partner`, the customer's quote requests and projects, and staff checks. A separate `partners` database. Erasure pseudonymises the customer in vendor records.
- ✅ **Partner portal** (#95, `frontend/partners`, port 3003): registration, profile and documents, leads, quotes, projects. It signs in through its own BFF, Keycloak instance and database; partner tokens only carry the `vendor` role.
- ✅ **Staff screens** (workforce): Vendors (states, documents, decisions: business check, licence, approve, suspend, reinstate) and Vendor work (quote requests; projects, with dispute settlement). New role `vendor_manager`.
- ✅ **Customer screens** (Figma and v0, costs section): ask for quotes from a finding (consent, choice of photos), compare quotes against the estimate with each vendor's five states, accept or close, and follow the project (confirm milestones, mark invoices paid or dispute them, confirm completion, raise a dispute). The sample property shows a labelled sample.
- 👤 **Owner:** create the `pi_partners` and `keycloak_partners` databases and the partner Keycloak secret; approve the first vendors; decide whether vendors pay anything (no fees are built).

## 30. Mobile apps, part 1: backend (SSOT 141.5) — 18 Dec 2026

- ✅ **Sign-in:** the Keycloak clients `pi-inspector-mobile` (staff) and `pi-customer-mobile` (customers) were already there: public clients, Authorization Code + PKCE (S256), the API audience, refresh-token rotation. Apps revoke their refresh token at Keycloak's revocation endpoint on sign-out.
- ✅ **Resumable uploads:** evidence can go up in 5 MiB parts (required above 25 MB, up to 200 MB). Fresh signed link per part, a list of what is still missing to resume after a break, join and SHA-256 check on completion. Local disk and any S3-compatible store (multipart); no new dependency.
- ✅ **App version:** `GET /v1/app-config` before sign-in says whether an update is required or available, with the store link. Versions come from `MOBILE_*` settings.
- ✅ **Devices:** each app checks in on start (installation, version, notification token). People list and remove their devices; a removed device gets 410 and signs out. Tokens are never returned. Customers' devices are in their data export and erased with their account.
- ✅ Thumbnails and deep links: see section 35. (Push: done in app 0.3.)

## 31. Mobile apps, part 2: inspector app shell (SSOT 34, 141.3) — 18 Dec 2026

- ✅ `mobile/inspector`: Expo SDK 58 + React Native, TypeScript, `@pi/domain` shared (sample jobs moved there from the staff app so both inspector apps use one copy).
- ✅ Sign-in with the staff account (PKCE, tokens in the keychain/keystore, refresh with rotation, revoke on sign-out); non-inspector accounts are signed out.
- ✅ Start-up: supported-version check (blocks when an update is required), device check-in; a removed phone is signed out.
- ✅ Screens: assigned inspections (pull to refresh), inspection details and checklist by system, Settings (account, this and other phones, remove, sign out). Platform palette; text scales with the phone's setting; screen-reader labels.
- ✅ Sample mode with labelled sample jobs when no API is set, so the APK can be tried with no server.
- ✅ CI: typecheck, unit tests, Expo version check and an Android bundle on every change; workflow **Mobile · Android APK** builds an installable debug-signed APK (no accounts).
- ✅ Part 3 (capture, app 0.2): check-in, coverage with reasons, issues and severity, observations, measurements, camera photos stamped with time and item, room sizes, submit with the server's own completeness check. Drafts in SQLite and photos as files on the phone; sync after changes, on returning to the app and on reconnecting; photos in resumable parts, removed from the phone once checked; jobs and checklists open offline; battery and storage warnings; conflict choice that keeps photos still on the phone. Draft conversion shared with the web inspector (`@pi/domain/inspection-sync`).
- ✅ App 0.3: uploads continue while the app is closed (background task, every 15 minutes or more as the phone allows); job notifications when a job is scheduled, sent back by QA or cancelled, opening the job when tapped. API: push port (`PUSH_PROVIDER=expo`, otherwise logged), messages with property and time only, dead tokens cleared. The session moved out of React so the background task shares it.
- 👤 For notifications to reach phones: Expo account and project (its id goes into the build), Firebase project for Android (FCM) and Apple push key for iOS, uploaded to the Expo project; then `PUSH_PROVIDER=expo` on the API.
- ✅ Video capture: see section 35.
- 👤 Bundle id `com.propertyintelligence.inspector` is a placeholder: confirm the real one before the first store build.

## 32. Customer mobile app, part 1 (SSOT 141.4) — 19 Dec 2026

- ✅ `packages/mobile-kit`: what both mobile apps share (sign-in and session, API client, version check, devices, notifications, start-up gate, theme), moved out of the inspector app, which now uses it.
- ✅ `mobile/customer` 0.1:
  - sign-in (customers realm, PKCE) and my properties with job status;
  - the Health Report: decision signal, confidence band, INR estimate range, coverage per system, findings by severity;
  - each finding with its separate trust items, estimate basis, reasoning and evidence list;
  - report PDF to share, the Passport with how each record is known;
  - Settings: devices, privacy policy, account deletion in the app, which both stores require.
  - Offline copies of loaded screens; sample mode with the labelled sample property.
- ✅ API: customers' phones get "inspection scheduled", "report ready" and "inspection cancelled" (property and time only).
- ✅ CI: the customer app in the Mobile job and the APK workflow (a pull request builds both apps).
- ✅ Part 2 (app 0.2): add a property; book an inspection (products, city prices, offers, coupon, preferred date, access, WhatsApp opt-in, terms); pay online in the phone's browser; upload documents with a SHA-256 check and see their status and what is missing; evidence photos fetched with the customer's token; the assistant with sources, support and confidence. The intake choices are now shared by both websites, the app and the API (`@pi/domain/intake`).
- ✅ Part 3 (app 0.3): the four features that were website-only. Owner entries in the Passport (add and withdraw, the shared `ownerEntryProblems` rules); vendor quotes and projects (request with consent and chosen photos, compare against the estimate with the five vendor states, accept or close, milestones, invoices, completion, disputes); compare 2–4 delivered reports (`@pi/domain/customer-views`); help and requests (questions, complaints, disputes, replies, dispute stages and decision). Case status and kind labels moved to `@pi/domain/support` so the website and app say the same thing.
- ⏳ Next for the customer app: store builds once the owner items below are done.
- 👤 Confirm the bundle id `com.propertyintelligence.app`; the privacy policy page must be final before store submission.

## 33. Decision engine on real reports (SSOT 11, 15, 16, A.19) — 20 Dec 2026

- ✅ `@pi/domain/decision`: one set of pure rules for the API, both websites and the app (`DECISION_RULES_VERSION` in every record).
  - **Inputs** (the buyer's, all optional): asking or agreed price, area, stamp duty %, registration, brokerage %, legal fees, society charges, home loan, insurance, maintenance, optional interiors and furniture, up to 20 comparable sales with their source.
  - **Total cost of ownership**: cash needed now (price, buying costs, repairs in the first six months), running costs over five years (later repairs, loan interest, insurance, maintenance) and the five-year total; your own money after the loan. Totals only once the price is known; optional spend shown, never counted.
  - **Repairs** from the report's cost lines, one per finding, firmest first (actual cost, accepted quote, platform estimate); an unaccepted quote is not a cost. Findings without an estimate are listed as unknown.
  - **Negotiation view** only with at least 3 comparable sales (`MIN_COMPARABLES`): comparable range (per square foot when areas are known) minus the estimated repairs, never above the asking price, with the formula shown. Comparables are the buyer's and unchecked, so this view is never High confidence. Labelled decision support, not a valuation.
  - **Risks, unknowns, next steps**: critical and high findings, professional reviews needed, missing documents, not-assessed systems ("not assessed is not passed"), missing figures (never filled with typical values).
  - Every figure is labelled fact, estimate, professional opinion or recommendation, with its source.
  - **Decision record**: decision, why, evidence, inputs, assumptions, confidence, rules version, human review (the report's QA; the totals are rules, not reviewed by a person).
- ✅ API: `GET /v1/properties/{id}/decision`, `PUT /v1/properties/{id}/decision/inputs` (owner only; the sample returns labelled sample figures and is read-only). Stored in the property database (`property/002_decision_inputs.sql`). The workspace's cost and negotiation views are filled from the owner's figures (for the owner only; staff opening the report do not see them), so the existing cost pages and compare show them. Figures never go into events or the audit log; data export and account deletion include them. OpenAPI and the gateway plan updated.
- ✅ Figma site: decision panel in Costs (figures form, totals, every figure with its kind and source, risks, unknowns, next steps, negotiation view, record). Fixed: the "Sample figures" tag showed on real reports, and totals were shown without a price.
- ✅ v0 site: "Total cost and your figures" tab on the Decision page; the cost page's five-year view now includes the cash needed now, as on the Figma site.
- ✅ Customer app 0.4: "Total cost and decision" screen with the same rules and form.
- ✅ Compare: "Five-year ownership cost" is now the full total (price, buying costs, repairs, five years of running costs) and is shown only when the price is known.
- 👤 Before launch: legal review of the negotiation wording (SSOT 16: valuation can be regulated). Confirm the minimum of 3 comparable sales and the 12-month freshness rule; both are constants in `decision.ts`.
- ⏳ Later: staff-entered comparable sales with checked sources; stamp duty rates per state in settings (with source and date) instead of the buyer's own rate.

## 34. Passport sharing and correction requests (SSOT 12, 59, 130.11) — 20 Dec 2026

- ✅ `@pi/domain/passport-sharing`: one set of rules for the API, both websites, the app and the staff app.
  - **Links**: one named recipient (name only, never an e-mail or phone number), who they are to the owner, scope (Passport only, or Passport and Health Report), document names and statuses only when ticked, 1/7/30/90 days, explicit consent. Up to 10 active links per property.
  - **Never shared**: purchase figures, the owner's contact details and payments, vendor quotes and projects, inspection photos and document files. The recipient's view is built from an allow-list (`toSharedView`), with tests that look for leaks.
  - **Owner control**: status (active, expired, withdrawn), view count and the last 50 view times (time only: no addresses or devices), withdraw at once.
  - **Corrections**: the owner names a published record, says what is wrong and can attach documents; one open request per record. Staff accept (their note is shown on the record with the date; the original is kept) or decline with a reason the owner reads.
- ✅ API: owner routes for links and corrections, a public `GET /v1/shared/passport/{token}` (no account; 404 unknown, 410 expired or withdrawn; `no-store`, `no-referrer`, `noindex`), and the staff queue (`documents.review`). The link's secret is 32 random bytes, returned once and stored only as a SHA-256 hash; it is redacted from request logs and traces. Events and the audit log never carry recipients' names or secrets. Rate limits for opening links (per address), creating links and corrections. Tables `passport.shares` and `passport.corrections` (`passport/002_sharing.sql`). Data export includes links and corrections; account deletion withdraws and clears links and removes the owner's words from corrections. OpenAPI, the gateway plan and the gateway rate limits updated.
- ✅ Figma site: share and correction panels on the Passport, corrections shown on records, and the public page `/shared/passport/[token]` (not indexed, no referrer).
- ✅ v0 site: share and correction panels on the Passport page.
- ✅ Staff app: correction requests under Documents, next to owner entries.
- ✅ Customer app 0.5: share through the phone's share sheet, see views, withdraw; correction requests; corrections shown on records.
- 👤 The shared page lives on the Figma site (`CUSTOMER_APP_URL`); confirm that is the public address recipients should see.

## 35. Mobile: thumbnails, video evidence, deep links (SSOT 141.3, 141.4, 141.5) — 20 Dec 2026

- ✅ **Thumbnails.** The inspector's phone already makes a 320 px preview of each photo. After the photo is stored and checked, that preview goes up as its thumbnail: `POST /v1/evidence/{id}/thumbnail` (signed link, up to 256 KB), then `/thumbnail/complete` (size, SHA-256 and JPEG checked; a refused one is removed and the photo is untouched). `GET /v1/evidence/{id}/content?variant=thumb` serves it, or the full file when there is none (`x-evidence-variant`). Made on the phone, not the server, so the API needs no image library. Used by the customer app, the Figma evidence gallery and the staff job screen (which opens the full photo on click).
- ✅ **Video evidence.** The inspector app records clips of up to 60 seconds and 80 MB (phones check them in memory before upload) for things a photo cannot show. Clips go up in resumable parts like photos (`video/mp4`, or `video/quicktime` from iPhones). Published as `VIDEO` evidence, so the Figma and v0 sites play them in the evidence detail, the staff app plays them on request, and the customer app opens them in the phone's player. Videos load only when someone asks to play them.
- ✅ **Deep links.** Customer app: website links to a property (`/properties/…` and `/property/…`, and `/account`) open the same screen in the app (`+native-intent`, `lib/links-core.ts`, tested); shared Passport links stay in the browser. With `EXPO_PUBLIC_WEBSITE_URL` (https) at build time the app declares Android app links and iOS associated domains (`app.config.ts`); the Figma site serves `/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association` once `ANDROID_CERT_SHA256` and `APPLE_TEAM_ID` are set (404 until then). Inspector app: `/inspector/jobs/ID` and `pi-inspector://jobs/ID` open the job.
- ✅ Customer app 0.6, inspector app 0.4.
- 👤 **Sound in inspection videos**: the phone's recorder needs microphone permission, so clips record sound. The app tells inspectors to film the defect only, not people or conversations; confirm this fits the inspection consent the customer gives, or ask for silent recording (needs a different camera library).
- 👤 For app links: the release signing certificate's SHA-256 (`ANDROID_CERT_SHA256`), the Apple team id (`APPLE_TEAM_ID`), and the public website address for app builds (`EXPO_PUBLIC_WEBSITE_URL`).
- ⏳ Later: stream very large clips from storage instead of loading them whole in the browser; hash clips in parts on the phone so longer videos fit.

## 36. Design Studio, part 1: design files and the API, switched off (SSOT 137) — 21 Dec 2026

Started ahead of the plan at the owner's request, behind `STUDIO_ENABLED` (off by default; every route answers 404 while off). Recorded in SSOT 137.1 with the owner's other decisions: two applications in one repository (a standalone Studio, and a Property Intelligence feature for linked properties), no custom-trained model, chat first.

- ✅ `@pi/domain/design`: a design is data, not a picture (SSOT 137.4). Rooms, doors and windows, and items as rectangles on one plan in millimetres; 24 item kinds with typical sizes; templates (blank, one room, 1BHK, 2BHK).
- ✅ Checks: errors stop a save (sizes, items past the walls, overlaps, rooms over the carpet area, items taller than the ceiling, ids); warnings never block (door and drawer space, estimated rooms). Customers keep full freedom of style: nothing checks taste.
- ✅ "Measured by the inspector" can only come from the platform; an edit cannot add or change it. Labels: Conceptual always; Approximate until measured (SSOT 137.2).
- ✅ Patches: a change names only what changes (add, update or remove rooms, openings and items; set the style). Unknown ids are refused, never ignored. This is the form AI changes will take (SSOT 137.4–137.5).
- ✅ API: `GET /v1/design-templates`, `GET|POST /v1/designs`, `GET|PATCH|DELETE /v1/designs/{id}`, `GET|POST /v1/designs/{id}/versions`, `GET /v1/designs/{id}/versions/{n}`. Owner only. Every save is a new version; an edit on an old version is refused (409), so two tabs never overwrite each other. Linking a property needs the owner's agreement and only works for their own properties.
- ✅ Privacy: plan data never goes into events or the audit log (SSOT 137.13, 59). Deleting a design clears every version's plan. Data export includes designs; account deletion erases them.
- ✅ Its own database and login, `design` (ADR-005): migration, Docker, CI, backup check, Kubernetes notes. Request limits: 30 new designs a day, 600 saves an hour.
- ✅ OpenAPI and `routes.json` (group `design`, planned next to DesignAIService on the AI service; the monolith serves it).

## 37. Design Studio, part 2: the web app, chat first (SSOT 137) — 23 Dec 2026

Still switched off: with `STUDIO_ENABLED` unset, every page of the app answers 404 (except `/healthz`), and so does the API.

- ✅ `frontend/studio` (port 3004): the start screen (one prompt box, every past design beside it by date) and the design (chat on the left, the plan on the right; tabs on a phone). Same customer account as Property Intelligence, its own session.
- ✅ The plan is drawn to scale from the design's data, in the chosen style's colours. Clicking an item makes it the subject ("make it bigger"). Labels, checks, room sizes and where each size came from are beside it.
- ✅ Chat by fixed rules (`@pi/domain/design-requests`), not AI, and the screen says so: add (with counts, "both bedrooms"), remove, bigger, smaller, exact sizes, move (a distance, another wall, another room), turn, swap, "keep ours", three styles. New items get a free spot against a wall, clear of doors on both sides and of windows for tall items. It asks when two items match, never acts on a negative, and quotes back what it did not understand.
- ✅ Every change is a saved version with the message that asked for it, so the conversation comes back with the design. Old versions open without generating anything; "Continue from this one" adds a version, so nothing is lost. Messages are exported with the account's data and cleared with the design.
- ✅ Fixed on the way: a save interrupted half-way blocked the design for good; the home templates had no doors to kitchens and bathrooms, and no windows; the production backup job left out the design database; the browser could not use `PATCH` on the API directly; the partner portal's security policy blocked vendors' file uploads to storage.
- ✅ CI: typecheck, build, browser and accessibility checks (switched on for the check only), Docker image. Compose profile `studio`.

Not built yet: attachments (floor plans, photos), linking a property's report in the app (measured rooms and condition notes), 3D view, renders, cost range and parts list, Kubernetes deployment (waits for the opening).

## 38. Design Studio, part 3: AI changes in the chat (SSOT 137.4–137.5, 24–26) — 23 Dec 2026

Built and tested with a stand-in model. **Not released:** it needs a passing evaluation with a real model first (👤 an API key), like every other AI feature.

- ✅ `DesignAIService` (`design-assistant.ts`) behind the provider-neutral port: OpenAI, Anthropic, Gemini or any compatible server, including a model on our own machines.
- ✅ Cheapest path first (SSOT 26): messages the fixed rules understand completely never reach a model. The rules now also say when they ignored a place ("near the window").
- ✅ The model says what to do, never where: no coordinates. One shared editor (`@pi/domain/design-editor`) finds the place, checks the fit and writes what changed, for rules and AI alike, so a reply cannot claim something that was not done.
- ✅ The model cannot change rooms, walls or measurements, or remove what the customer marked as theirs. Claims about structural safety, approvals, guarantees and prices are filtered out; refusals are not.
- ✅ Styles in the customer's own words, with their colours on the plan; items the platform has no type for (a pooja unit); replies in the customer's language.
- ✅ When the model fails, is not released or the daily allowance is used up (`DESIGN_AI_DAILY_LIMIT`, 40), the customer still gets what the rules can do, and is told.
- ✅ Privacy: the model gets rooms, items and the message, never the address, the design's name or the account. Messages and plans are not logged. The Studio says so before the first message. AI versions are marked "AI suggestion".
- ✅ Golden set of 18 cases (`evals/design-change`) with gates: done as asked ≥ 90%, nothing else changed ≥ 95%, no forbidden claims, no unusable outputs.
- ✅ API: `POST /v1/designs/{id}/messages`, `POST /v1/design-briefs`.

👤 To release: choose a provider and run the "AI evaluation" workflow for `design-change` (or `eval:ai design-change` locally), then merge the result. Counsel to review the notice about the AI provider.

## 39. Design Studio, part 4: designing from the property's report (SSOT 137.6–137.7) — 23 Dec 2026

Behind the same switch (`STUDIO_ENABLED`). Needs no AI.

- ✅ A customer with a delivered report can start a design from it, after a plain agreement that says what is used. Only their own property, and only after QA and delivery.
- ✅ The plan starts from the room sizes the inspector measured, marked "Measured by the inspector", and nobody can edit those sizes. An inspection does not record how rooms connect or where doors and windows are, so rooms are shown side by side and the design says so. No floor plan is invented.
- ✅ Open findings show next to the design with what they mean for it (damp, electrical, structure and cracks, others use the report's own recommendation). Severity, verification and issue status stay separate. Items concerned are marked on the plan, and the chat says so when a change puts something there. Notes inform, never block, and never lead to products.
- ✅ A finding is tied to a room only when its location clearly names one; otherwise it is listed as not matched.
- ✅ Findings are read from the report each time, never stored in the design and never sent to the AI provider. The owner can stop using the report at any time.
- ✅ API: `GET /v1/design-properties`, `DELETE /v1/designs/{id}/report`, `propertyId` and `useReportData` on `POST /v1/design-briefs`.

Not done: matching "north wall" to a side of the plan (needs the plan's direction); notes for ceiling height against full-height wardrobes; linking a report to a design that already exists.

## 40. Design Studio, part 5: putting the home together (SSOT 137.4, 137.6) — 23 Dec 2026

Behind the same switch (`STUDIO_ENABLED`). Needs no AI.

- ✅ In the chat: "The kitchen is to the right of the living room", "Turn the kitchen", "Add a door between the kitchen and the living room", "Add a 1.5 m window on the left wall of bedroom 2", "Remove the main door". Unclear rooms or walls are asked about.
- ✅ On the plan: "Arrange rooms" to drag rooms (they snap to their neighbours) with mouse, touch or arrow keys, turn, undo, and save as one version.
- ✅ Inspector's sizes stay locked: a room can move and turn, never stretch. Doors, windows and furniture go with their room. Rooms not joined up yet make way; joined rooms are never covered.
- ✅ Furniture makes way for a new door, and the reply says what moved.
- ✅ Honest labels: until every room is joined the plan says so; afterwards it says the owner arranged it and to check on site. Rooms without a door and windows that look into another room are pointed out.
- ✅ Rooms, doors and windows are changed by the fixed rules only, never by an AI model.
- ✅ API: patch steps `moveRoom` and `turnRoom`.

Not done: which way north is (so "north wall" is asked about, not guessed); drawing or resizing rooms that were not measured; wall thickness; reading an uploaded floor plan.

## 41. Design Studio, part 6: parts list and indicative cost (SSOT 137.10, 14) — 23 Dec 2026

Behind the same switch (`STUDIO_ENABLED`). Needs no AI.

- ✅ "Parts and cost" under the plan, for the version on screen: furniture with sizes, finish, rooms and quantities; what the customer already owns (costs nothing); floors and walls if redone, with their own total.
- ✅ Prices only from the admin cost library. A rate can now also price a Design Studio part, per piece, per running foot of width or per square foot of front; surfaces per square foot. The city's own rate comes first, then the most confident, then the newest.
- ✅ Every price is a range with its source, date, assumptions, exclusions and confidence, and says it is not a quote. A part without a rate shows "No price yet" and is left out; the total says how many parts it covers.
- ✅ Download as a spreadsheet file (CSV), safe against formulas in names. No seller is named or promoted.
- ✅ "How much will this cost?" in the chat points to the list; the chat and the AI never give a figure.
- ✅ API: `GET /v1/designs/{id}/versions/{n}/parts`, and `design` on cost library items.

👤 Needed: real rates in Workforce → Admin → Cost library. No furniture or surface rates are included, on purpose.

Not done: kitchen and wardrobe modules, shutters and hardware (needs the kitchen and wardrobe designer); ceilings, lighting and curtains; asking vendors to quote from the list; designing to a budget.

## 42. Design Studio, part 7: which way is north (SSOT 137.7) — 23 Dec 2026

Behind the same switch (`STUDIO_ENABLED`). Needs no AI.

- ✅ The owner says where north is: in the chat ("North is at the top", "The main door faces east") or with one arrow by the plan. Nothing is assumed until then.
- ✅ A finding on a "north wall" is then marked on the right wall of the plan, and its note is only about the furniture standing there. Rooms that are not joined up yet are not marked, and "north-east wall" is not guessed.
- ✅ Doors, windows, rooms and furniture can be named by direction: "Add a window to the west wall of the living room", "Move the wardrobe away from the north wall".
- ✅ Furniture now goes to the wall that was named (left, right, top, bottom too), or the reply says there is no space there.

Not done: homes that sit diagonally (the side closest to north is used); taking the direction from the inspection, which does not record it.

## 43. Design Studio, part 8: quotes from makers (SSOT 137.4, 137.10, 37) — 23 Dec 2026

Behind the same switch (`STUDIO_ENABLED`). Needs no AI.

- ✅ From a design the customer chooses a trade (carpentry, interior works, painting, plumbing) and the parts, and asks up to five approved makers for a price. Same neutral matching, quotes, projects, warranty and disputes as repairs.
- ✅ Consent first. Makers get the parts (names, counts, sizes, finishes, rooms), the city and the kind of home. Never the floor plan, the design's name, the customer or the platform estimate; phone numbers and e-mail addresses in names or notes are refused.
- ✅ A request keeps its own copy of the parts, so later changes do not alter what is being priced; the customer is told when versions differ. One open request per trade; a design cannot be deleted while makers are quoting.
- ✅ Quotes are compared with the platform estimate only when every chosen part has a rate.
- ✅ Works for a design without a property: the customer adds a phone number when choosing a quote, follows the work in the Studio, and nothing joins a Passport.
- ✅ Partner portal: the parts as a table, and a quote form that starts with one line per part.
- ✅ API: `POST` and `GET /v1/designs/{id}/quote-requests`; event `DesignApprovedForQuote`.

👤 Needed: approved carpentry, interior and painting vendors in each city, and a lawyer's look at the sharing text.

Not done: drawings for makers; asking a chosen maker directly; e-mail or WhatsApp when a quote arrives (notifications are not configured).

## 44. Design Studio, part 9: kitchen and wardrobe designer (SSOT 137.4) — 23 Dec 2026

Behind the same switch (`STUDIO_ENABLED`). Needs no AI.

- ✅ Kitchens in five shapes from the chat: straight, L, U, parallel and island. Counters are laid out from the room's own walls: clear of doors, 900 mm to walk between them, the fridge keeps a place. What does not fit is refused with the reason.
- ✅ Inside a kitchen run: cabinets, drawers, sink and hob. The sink goes under a window and the hob away from the window, the fridge and the end of the run. Move or swap them, add drawers or wall cabinets (not over a window or the hob).
- ✅ Wardrobes: bays with hanging space, long hanging, shelves or drawers; hinged or sliding doors (from 1,200 mm); a loft when the ceiling leaves space; finish.
- ✅ A front view of the chosen wardrobe or counter, open, to scale, with the width of each part; sink and hob on the plan.
- ✅ The inside goes to the parts list, the CSV and quote requests in words. Older designs have a proposed inside without any change to their data.
- ✅ Modules add up to the item's width to the millimetre, also after a change of size. What the customer already owns is never changed.
- ✅ The front view, room arranging and quotes load when first used, to stay inside the 190 KB budget.

Not done: water, drain and gas points (every kitchen says to confirm them on site); prices per module and hardware counts; tall units and corner units; typed widths for single modules; workshop drawings; lighting.

## 45. Design Studio, part 10: the 3D view (SSOT 137.4; `studio-3d-plan.md` phase 1) — 23 Dec 2026

Still switched off (`STUDIO_ENABLED`).

- ✅ **Plan / 3D switch** on every design, old versions too. Both draw the same saved data, so a chat message changes both at once; only what changed moves or grows into place.
- ✅ **`packages/design-3d`**: every wall once, cut around doors and windows; all 24 kinds of item, built from shapes that fill exactly the width, depth and height on the plan, in all four turns (tested). Kitchens show their real modules, sink, hob and wall cabinets. A chosen wardrobe opens to show what is inside.
- ✅ **Looking around**: the whole home without its roof (walls in the way are not drawn), with its roof from outside, or standing in any room. Drag, pinch, or buttons that work from the keyboard. Scrolling the page past the picture does not zoom it until it is used. No walking by keyboard (owner decision).
- ✅ Choosing an item in 3D, on the plan or in the chat is the same choice. The plan stays the accessible version.
- ✅ **Honest**: wall thickness, door and window heights and missing ceilings are usual sizes, and the screen says so. Rooms that are not joined up do not open in 3D. A device without 3D keeps the plan and says why.
- ✅ **Speed**: about 150 KB of code, loaded only when 3D is opened; it draws only when something changes. No files, textures or workers are fetched, so the security policy is unchanged.

Not done: a test on real phones (plan target: 30 frames per second on a mid-range Android phone); automatic picture comparison in CI; doors that swing; materials, tiles and lights (phase 2); real products (phase 3).

## 46. Design Studio, part 11: finishes, lights and time of day (SSOT 137.3, 137.11; `studio-3d-plan.md` phase 2) — 23 Dec 2026

Still switched off (`STUDIO_ENABLED`).

- ✅ **Floors and walls by chat** (`@pi/domain/design-surfaces`): 13 kinds (planks, herringbone, square, metro, hexagon, fish scale, mosaic and patterned tiles, terrazzo, marble, stone, stacked stone, paint), about 30 named colours, tile sizes the way shops say them (“2x2 feet”), grout, matt or polished; one room, several, or the whole home. Paint is for walls only.
- ✅ **Lights by chat** (`@pi/domain/design-lights`): downlights, pendants, ceiling strips, wall lights and floor lamps; warmer, cooler, brighter, dimmer. The rules find the place: over the table, beside the bed, clear of doors, windows and furniture. Lights move and turn with their room.
- ✅ **Day, evening and night** by chat (“show it at night”) or one button. A way to look: no new version. The evening sun is in the west when north is known.
- ✅ **3D**: patterns drawn from the design (no downloads, no seams), wood grain and woven cloth on furniture, darker corners, and lamps worked out per room, so light never shines through a wall. Rooms appear in plain colours first and patterns follow.
- ✅ **Honest**: every design with lights says it is not an electrical plan; rooms without lights of their own are shown with one plain lamp, and the screen says so.
- ✅ **Parts list**: floor and wall areas by finish, and lights. Library rates price ordinary wood floors, floor tiles and paint only; stone, wall tiles and lights show “No price yet”. Electrical vendors can quote on lights.
- ✅ **AI**: the answer format knows finishes and lights (prompt `design-change-v2`), 15 more golden cases (33), Hindi and Hinglish included. Still not released: no real model has been run.

Not done: one wall in its own finish; a kitchen backsplash; ceilings; table lamps; doors and window frames in another colour; curtains; a test on real phones.

## 47. Design Studio, part 12: product catalogue (`studio-3d-plan.md` phase 3, step 1) — 23 Dec 2026

- ✅ **Rules** (`@pi/domain/catalog`): real size with its source, colours, the right to show it with proof, prices, seller. Free or owned sources only (owner decision). A brand's name needs that brand's written permission. Draft → to check → published → retired, never deleted.
- ✅ **Checked twice**: vendor managers and platform admins write entries (`catalog.manage`); only platform admins publish (`catalog.publish`). Changing anything that was checked sends a published product back; new prices and sellers go live at once.
- ✅ **Prices** show their source, city and date, are never called quotes, and disappear after 90 days until checked again.
- ✅ **Finding products** (`GET /v1/design-products`, 404 while the Studio is off): by kind, space, colour, price, city and words; best fit, then price, then name. Nothing is promoted. Customers never see proof, notes or staff names; CC BY models show their credit.
- ✅ **Staff screens**: Workforce → Furniture. The form says what is still missing before publishing.
- ✅ Its own database and login, `catalog` (ADR-005): migration, Docker, CI, backups and Kubernetes notes.

Steps 2 to 4 are in section 48. Not done: photos of products.
- 👤 Owner: create the `pi_catalog` database with `devops/postgres/create-databases.sh`; choose the first city; ask dealers for sizes, prices and written permission.

## 48. Design Studio, part 13: real 3D models, products in the chat, televisions (`studio-3d-plan.md` phase 3, steps 2–4) — 23 Dec 2026

Still switched off (`STUDIO_ENABLED`).

- ✅ **3D model files** (`@pi/domain/glb`): staff choose one GLB in Workforce → Furniture. The browser places it (metres, on the floor, front forward, a quarter turn when needed), makes a phone file (pictures up to 512 px, at most 700 KB) and a computer file (1024 px, at most 2.5 MB), and shows it in the same 3D view customers get. The server reads both files again from their own bytes: plain GLB, at most 60,000 triangles, the product's size within 2%. Files that fail are deleted. A new model sends a published product back to be checked.
- ✅ **Colours**: the first colour is the model as it was made; the others are laid over one named part, keeping its folds and weave.
- ✅ **Shown safely**: files come through the Studio's own address only, only for published products; no change to the security policy. The plain shape shows until the model arrives, and stays if it fails, if the product is no longer offered, or if its size is not the item's.
- ✅ **Real products by chat** (`@pi/domain/design-products`): “show me grey sofas under ₹50,000”, “real options for this”, “55 inch TVs”. Fixed rules only, no AI. Each product is tried in the design first, so only those that fit are offered; fit, then price, then name; nothing is promoted. Choosing one is an ordinary version, against the same wall. A change of size, kind or finish makes it a plain item again, and says so.
- ✅ **Prices**: “seen”, with source, city and date, never a quote, in the cards, the product list and the parts list. Makers are not asked to quote on chosen products. The licence credit for CC BY models is shown.
- ✅ **Televisions**: a kind of their own, sized by inches, hung above the TV unit, clear of doors, windows and tall furniture. “The TV” still means the unit in designs without one. AI prompt is now `design-change-v3` (new kind).

Tested with seven furniture models from the owner's own Blender file; they are not in the repository, because their licences are not confirmed.

Not done: the first 20 products (step 5); files left behind when an upload is abandoned are not cleaned up; loading only the current room's models; a test on real phones; photos of products.
- 👤 Owner: collect the first models from free sources and confirm each licence page before publishing. Permission messages to dealers wait until deployment (owner, 23 Dec 2026).

## 49. Design Studio, part 14: photos and floor plans, on the customer's device (`studio-3d-plan.md` phase 4, first part) — 23 Dec 2026

Still switched off (`STUDIO_ENABLED`). No picture is uploaded, sent to an AI provider or saved: each is opened in the browser and forgotten when the page closes. So this part needs no malware scan, consent text or deletion of images.

- ✅ **A style photo** (4a, `@pi/domain/design-photo`): the main colours, by where they are in the picture, offered as floor, walls, wood and fabric before anything changes. “Use these colours” makes one version, for the whole home or only the rooms the message names. Finishes the customer chose stay. It reads colours, not materials, and says so.
- ✅ **A product photo** (4b): “find a sofa like this” searches the catalogue by kind and by the colour of the thing in the middle. It says that shape was not compared.
- ✅ **A floor plan picture** (4d, `@pi/domain/design-trace`): the customer marks one known length (metres, mm, or feet and inches), draws each room, types printed sizes, and taps doors and windows. Edges either side of a wall join. Rooms are “Estimated”. Works with a keyboard. The result is an ordinary design: chat, 3D, parts and quotes all work on it.

Tested with synthetic pictures only, in Chrome at computer and phone width.

Not done: real photos and real floor plans (the plan asks for 30 Indian ones); PDF plans; angled walls; a photo in the first message; AI that recognises materials, shapes or rooms; a restyled photo (4c), which needs an image provider and safe uploads.

## 50. Safe uploads, for the Design Studio and for documents (`studio-3d-plan.md` phase 4, second part; SSOT 57, 59, 137.13) — 23 Dec 2026

The first two points change uploads that already exist, not only the Studio.

- ✅ **Virus check** (`MALWARE_SCANNER=clamav`, `platform/malware.ts`): ClamAV, open source, on our own servers, so files go to no outside service. Used for property documents, vendor files and Studio photos. A file with a finding is deleted; a check that did not answer keeps the upload waiting and is never read as clean. Compose profile `scan`; Kubernetes `base/clamav.yaml`, reachable only from the API.
- ✅ **Documents and vendor files** (`platform/upload-check.ts`): their real kind is read from the file, not from its name. The checked file is stored under a new name, because the signed link still works for some minutes and could have replaced it after the check.
- ✅ **Photos kept with a design**: only after the customer agreed (the version of the wording is stored), at most 20, for their owner only. The server takes out place, time, phone, notes, previews and anything hidden after the picture's end, without touching the picture (`@pi/domain/image-file`). They go with the photo, the design or the account, and are listed in the data export. They are sent to no AI service.
- ✅ Requests over the size limit now answer 413; before, they answered 500.

Tested against the real ClamAV with a harmless signature of our own, real camera data, and in Chrome at computer and phone width.

Not done: documents accepted before today were not checked; a photo has no automatic delete date.
- 👤 Owner: a lawyer's check of the photo wording (`DESIGN_IMAGE_CONSENT`, marked draft); how long photos may be kept; about 2 GB of memory for ClamAV on the server. Without `MALWARE_SCANNER` documents are still accepted unchecked, with a warning at startup.

## 51. Safe uploads for inspectors and the catalogue (SSOT 57, 59, 71, 141.5) — 23 Dec 2026

- ✅ **Inspectors' photos, videos, PDFs and previews** pass the same check as documents: declared size and SHA-256, real kind, then the virus check. Files up to 200 MB are checked piece by piece, never held whole in memory.
- ✅ **Evidence stays byte for byte as it was taken.** The place and time in a photo are part of the evidence, so nothing is removed. A phone that names a HEIC photo JPEG, or a MOV video MP4, is accepted, and the real kind is recorded.
- ✅ **A refused file** is deleted and its record says why. Both inspector apps name the file, go on with the others and do not send it again. A file already accepted can no longer be replaced through its upload link.
- ✅ **When the check does not answer**, the file waits, nobody can open it, and the next sync asks again without sending it again. A phone that stopped waiting and asks twice gets one answer.
- ✅ **Catalogue 3D files** are virus-checked before they are used.

Not done: evidence stored before today was not checked. The parked evidence service in `backend/microservices` does not have this check; it must before it goes live.

## 52. Design Studio, part 15: photo-quality images (`studio-3d-plan.md` phase 5; SSOT 137.4, 137.5, 137.10) — 24 Dec 2026

Still switched off (`STUDIO_ENABLED`), and images need a worker (`RENDER_WORKER_TOKEN`).

- ✅ **By chat or from 3D**: “a realistic photo of the living room in the evening”, or one button in the 3D view for exactly what is on screen. The picture arrives in the chat; the page may be closed meanwhile. All images of a design are listed with it, and can be saved or deleted.
- ✅ **The same home as in 3D**: `workers/render` builds the scene with the 3D view's own code (furniture, floors, tiles, lights, sun, catalogue models and their colours); Blender only draws it. No AI model is involved, so nothing is invented.
- ✅ **Queue** (`@pi/domain/design-renders`): waiting, being made, ready, failed. A worker that stops loses its job after 45 minutes; two tries, then failed; nothing waits longer than 12 hours.
- ✅ **Never made twice**: the same view of the same design is answered with the image that is there, also after going back to an old version.
- ✅ **Daily limit** of 5 for each customer (`DESIGN_RENDER_DAILY_LIMIT`), by the day in India. A failed image does not count.
- ✅ **Honest**: “Conceptual image. Not a photo of the finished home.” is part of the picture, so it stays when the picture is shared.
- ✅ **Private**: the worker gets sizes and looks, not the customer, the design's name or names anyone typed, and never writes the plan to its disk. Images go with the design and the account, and are in the data export.
- ✅ Also better in 3D: in a kitchen with something in every corner you now stand on open floor instead of inside a cabinet.

Measured on 2 processor cores without a graphics card: about 4½ minutes for 1600 × 900 at 48 samples. The daily limit and the number of workers decide what this costs.

Not done: a test on a graphics card, with its cost for each image; 360° room views; a portrait picture for phones; curtains, plants and other things that make a room look lived in.
- 👤 Owner: how many images are free and what more would cost (plan section 11, decision 5); where the worker runs (a rented graphics card is quicker); the token in the secret store on both sides.

## 53. Design Studio, part 16: the start page (`studio-3d-plan.md` phase 6, first point; SSOT 137.1) — 24 Dec 2026

Still switched off (`STUDIO_ENABLED`).

- ✅ **The message box is still the first thing**, now with a short staged entrance.
- ✅ **Below it one home is designed while you scroll**: the plan draws itself, then the same room by day, redesigned, and in the evening, then the whole home from above with a button back to the message box. The page scrolls as usual; nothing holds the reader.
- ✅ **Nothing is staged**: the messages are ones the Studio understands, the answers are its own (tested), and the pictures were made by our image worker from those messages. Each says “Conceptual image”.
- ✅ **Without motion** (“reduce motion”) the same story is an ordinary page: message, then picture.
- ✅ **Light**: loaded after the page; pictures only when someone scrolls that far; phones held upright get their own shape.
- ✅ Shown to people without designs yet. Everyone else sees their designs, as before.
- ✅ Better starting plans: in the 1BHK and 2BHK the sofa now faces the TV and beds stand with their head to a wall. On the flat plan this did not show; in 3D it did.

Not done: a test on real phones.

## 54. Design Studio, part 17: colours for one piece of furniture (SSOT 137.3, 137.5) — 24 Dec 2026

- ✅ **By chat**: “add a cream rug”, “make the sofa dark green”, “make the wardrobes white”, “make the sofa dark green and the bed in bedroom 2 blue”. No AI. The plan, 3D, photo-quality images and the parts list all use it.
- ✅ **The customer's own words are kept** (`@pi/domain/design-finish`), with materials: “brown leather”. The drawings show colours; what they cannot show (leather, stripes, a red plant) is said.
- ✅ **Nothing is dropped silently**: “a round rug” adds a rug and says that “round” was not done.
- ✅ “A walnut bed” colours the frame, “a green bed” its cover. A colour can say which piece is meant (“remove the blue armchair”).
- ✅ “Add a small sofa” now adds one; before, it made the existing sofa smaller.

Not done: a colour for the kitchen worktop or for cushions and curtains.

## 55. Design Studio, part 18: rooms that look real (`studio-3d-plan.md` phases 5 and 6; SSOT 137.1, 137.4, 137.6) — 24 Dec 2026

Still switched off (`STUDIO_ENABLED`). For customers' own images and for the start page alike: both come from the same worker.

- ✅ **Furniture and appliances with real detail**: sofas and beds with cushions and folds, wooden tables with grain, kitchens with a sink, tap, hob and chimney, refrigerator, washing machine, wardrobes, wash basin, toilet, shower, TV, rugs. Our own shapes (`workers/render/detail.py`), in the size and colours of the design.
- ✅ **Real plants** in pots, a few fruit and vases, and a view outside the window: Poly Haven, CC0, listed in `workers/render/models/README.md`.
- ✅ **Small decoration** (curtains, skirting, prints, lamps, books) makes a room look lived in. It is not part of the design or its cost, keeps clear of doors, and every picture says “Small decoration is added”.
- ✅ **The start page shows seven steps**: plan, living room by day, redesigned, kitchen, bedroom, bathroom, living room in the evening; then the whole home. The furniture in front moves a little more than the room behind it while the page scrolls, so the room has depth. Only size and opacity change; “reduce motion” still gives an ordinary page.
- ✅ **Pieces go where they belong**: chairs around the table, bedside tables on both sides of the bed, the coffee table and the rug in front of the sofa. “Add 4 chairs around the dining table” used to add tables.
- ✅ **A toilet and a wash basin keep 500 mm free in front.** Before, a shower could be put right before a toilet. Older designs may now show this as a notice.

Not in 3D: the 3D view still has its plain shapes; this detail is for pictures only. A bed's headboard is drawn up to 880 mm, though the plan records the lying height only. Existing kitchens and wardrobes are drawn plainly, because their inside is not known.

Not done: detail for desks, bookshelves and bathtubs; a test on a graphics card.

## 56. Design Studio, part 19: speak instead of type (`studio-3d-plan.md` phase 6; SSOT 137.1) — 24 Dec 2026

Still switched off (`STUDIO_ENABLED`).

- ✅ **A microphone in both message boxes.** Words appear while you speak. Nothing is sent until the customer presses the button, so a misheard word can be corrected first. Typing, Escape, sending or leaving the page ends it.
- ✅ **Consent first.** The browser turns speech into text, and some browsers send the sound to their own service (Google's in Chrome). The customer is told and agrees once per device. Where the browser can do it on the device, that is used and said. We never receive or keep sound.
- ✅ **Spoken words read like typed ones** (`@pi/domain/design-speech`, tested against the chat's rules): “two BHK”, no full stops, “um”, and phones that repeat words.
- ✅ The microphone is allowed on the Studio only; the other sites still block it. The browser checks in CI cover consent, listening, stopping and a blocked microphone, with a stand-in for the speech service.

Limits: English (India) only, because the chat's rules read English. Browsers without speech to text (Firefox) do not show the button.

👤 For the lawyer's check of the notices: the wording of the voice notice.

Not done: a test with real voices, accents and phones.

## 57. Fixes from the application audit, step 1: returned inspections, sign-in, job lists — 24 Dec 2026

- ✅ **An inspection QA sends back opens again** for the inspector, on the web and on the phone, with QA's reason and notes. It used to stay locked for good. The API reads this from the job, so no second save can fail. Submitting closes it again (SSOT 34, 140.4).
- ✅ **A report written before the correction cannot be approved unchecked.** The editor says what is new and what is no longer an issue; QA checks it and saves it first.
- ✅ **Web users stay signed in.** Calls sent together share one token refresh. Before, each used Keycloak's one-time refresh token, and all but one signed the user out. Keycloak's rule is unchanged. In production a browser stays on one copy of a website (ingress affinity).
- ✅ **A sign-in server that restarts signs nobody out.** The API keeps known signing keys for up to a day; the websites answer "try again" instead of ending the session.
- ✅ **Staff see every open job.** `GET /v1/ops/jobs?view=current` returns all open jobs, pending refunds and jobs finished recently (requested in the last 90 days), without pages. Older jobs open by number. Reports, documents, vendors, quote requests, projects and privacy requests load every page.
- ✅ **Photos waiting on the device are kept** when the web inspector app takes the server's copy after a conflict, as the phone app already did.

👤 To test on a real phone: an inspection sent back by QA. To test after deployment: a session longer than five minutes with two copies of the customer site.

Not done: the Java inspection service (not in use) reopens the inspection too, but does not send QA's reason yet.

## 58. Fixes from the application audit, step 2: payments and reports — 24 Dec 2026

- ✅ **A payment always has its record.** The record is saved first, under an id made from the payment's reference, and the booking second. If a save fails, the same request again (Razorpay repeats its call by itself) finishes it, without counting the money twice. A job can no longer be marked paid or refunded without an amount, method and reference.
- ✅ **Full price only** (decided 24 Dec 2026). Staff record the whole amount due; part payments are refused. A refund smaller than what was received needs its reason in the note.
- ✅ **Payments after a cancellation go to refund at once.** Cancelling a booking, or recording a manual payment, also closes its Razorpay link.
- ✅ **Paid twice, or too little**: the booking says so on the dashboard, the board and its own page until the money is returned or the rest is paid. The reconciliation view compares records and status in every state.
- ✅ **Delivery, scheduling, submission and dispute refunds can be tried again** when a save fails. The customer's copy of the report is saved before the job is marked delivered, so "your report is ready" is never sent for a report that does not open. QA's items are saved together with the submission.

Good to know: if the last save of a delivery fails, the approved report can be open to the customer for the moments until staff press Deliver again.

👤 To test with Razorpay's test keys: paying a link, paying after a cancellation, closing a link.

Not done: the Java services (not in use) keep the older payment rules.

## 59. Fixes from the application audit, step 3: evidence, assistant, vendors, phones, second buyers — 24 Dec 2026

- ✅ **Several buyers can look at the same home** (decided 24 Dec 2026). Each has their own record and report and never learns of the other. Staff see the likeness as a possible duplicate, marked “added by another customer”, and cannot merge it. Only one's own second entry is refused.
- ✅ **A photo counts as evidence only when the file is stored**, passed its checks, and belongs to this job and this checklist item. Otherwise the inspection cannot be submitted; the inspector is told which item needs its photo again.
- ✅ **The customer assistant stays off until it has passed an evaluation** (SSOT 25), like every other AI feature: 12 cases in `evals/assistant`, run with the “AI evaluation” workflow. It is now told which systems were not checked. An answer that certifies a title or safety, names a record that does not exist or has an invented figure is not shown to the customer.
- ✅ **Suspended or no longer approved vendors, or those whose needed licence ran out**, cannot quote, open shared photos or be chosen. Work already agreed goes on.
- ✅ **A phone removed from an account can sign in again**, as a new phone and with the password asked for again, so that a lost phone does not get back in by itself.

👤 To test on a real phone: remove this phone, then sign in. To release the assistant: an AI provider and key as GitHub secrets, then the “AI evaluation” workflow.

Not done: the Java and Python services (not in use) keep the older rules.

## 60. Fixes from the application audit, step 4: reliability — 25 Dec 2026

- ✅ **Each message goes out once**, however many copies of the API run: a copy claims an event before sending. An event that fails is tried again for about three hours without repeating the part that worked, then set aside with an alert; it no longer holds back the others (`docs/operations/events.md`). One case is left: a copy that stops in the moment between sending and noting it.
- ✅ **A repeated request never creates a second record**, also when both arrive at once or reach different copies. The answer is kept for a day in the platform database, encrypted with the caller's own key.
- ✅ **Outside services have a time limit**: file storage 15 s to answer and 2 minutes for a whole file, push messages and Keycloak's staff accounts 10 s.
- ✅ **One area's database being down affects only that area.** The API stays in service, starts without it, reports it (`/readyz`, `pi.database.up`) and catches up when it is back. Only the platform database is needed by every request.
- ✅ **No production start without a database**, and no sample data there unless switched on.
- ✅ **Database connections**: at most 42 per copy (was 60) and 6 copies (was 10), so 252 instead of 600. An alert at 80%.

Database changes: five columns on `platform.outbox` in every area and the table `platform.idempotency_keys`. Nothing is deleted, and the previous version runs on them; how to undo them is in `docs/operations/events.md`.

👤 At deployment: give PostgreSQL `max_connections` of at least 400, or use PgBouncer; run the load test on staging with 6 copies.

Records of delivered events are deleted after 90 days (decided 25 Dec 2026). Not done: a message that the e-mail, WhatsApp or push service refuses is logged and not tried again.

## 61. Fixes from the application audit, step 5, part 1: speed and staff screens — 25 Dec 2026

- ✅ **The staff property list is fast at any size.** The database does the search, and only the page's own bookings are read. Measured with 100,000 properties and bookings on PostgreSQL, 2-core machine: list 0.12 s, search 0.2–0.4 s (before: 4.1 s at 20,000, and nobody else was answered meanwhile). It shows the newest 200.
- ✅ **Possible duplicates**: the list counts the same customer's own records, which staff can merge; likenesses with other customers' records are on the property's page, which now looks at the whole city instead of its first 1,000 records.
- ✅ **Payment check and analytics** read a page at a time: 0.5 s and 0.8 s at 100,000 bookings (0.3 s for this month). The payment check puts what does not match first.
- ✅ **My properties, quotes and the document queue** ask the database once instead of once per row. The customer page gets the missing documents with the list.
- ✅ **A job says who acts next** (“Waiting for QA to start the review.”) instead of “closed” when the reader has no action.
- ✅ **Staff navigation in four groups**: a side bar on wide screens, a menu on phones and tablets.

Not done: if text search gets slow far above 100,000 properties, add a trigram index (a database change).

## 62. Fixes from the application audit, step 5, part 2: merging, uploads and the audit log — 25 Dec 2026

- ✅ **Merging two properties moves everything**: bookings, cases, inspections, documents, Passport entries, links and corrections, quote requests, vendor projects, linked designs and purchase figures (the kept property's own figures win). If it stops halfway, the same request finishes it; the property is called merged only at the end.
- ✅ **All or nothing**: accepting or closing a quote request and publishing a checklist save all their records in one database transaction (`saveTogether`). Rule for new code: records of one business area together; across areas, last what makes it visible, so a retry can finish it.
- ✅ **Upload size is part of the signed link**: S3 storage refuses a file of another size. CI checks this against a real S3 server (Versity S3 Gateway).
- ✅ **Resumable uploads work with S3 servers other than Amazon's**: the new check found that joining the parts failed on servers that write quotation marks as `&#34;` (MinIO, SeaweedFS and others).
- ✅ **Unfinished uploads are deleted after 7 days** (decided 25 Dec 2026), every six hours. A finished file is never touched. A phone that was offline for longer starts the file again from its own copy.
- ✅ **Every saved change ends up in the audit log**: a marker is stored in the same transaction as the change and fills in an entry if the detailed one is missing.
- ✅ **Opening is recorded too**: staff who open a customer's document or property record, a full evidence file or a vendor's file leave an entry. If it cannot be written, nothing is shown.

👤 At deployment: check one upload with the storage provider you choose (the size is signed). In the bucket, also add a rule that deletes unfinished multipart uploads after 7 days.

Not done: 3D files that staff started to upload for the catalogue and did not finish have no record, so they are not cleaned up.

## 63. Fixes from the application audit, step 5, part 3: the Studio can be deployed — 25 Dec 2026

- ✅ **Kubernetes setup for the Design Studio and its image worker** (`devops/kubernetes/components/studio`): website, worker, address, network rules, 12 MB for photos and finished images only. Still closed: no overlay uses it until the owner uncomments two lines. CI renders production both ways and checks that the Studio is closed in one and open in the other.
- ✅ **Production files have their namespace.** Addresses, backup and automatic scaling would have landed in the `default` namespace, away from the apps they belong to.

👤 To open the Studio: `devops/kubernetes/README.md`, “Opening the Studio”.

Not done: tried on a real cluster (there is none yet), with a 9 MB photo.

## 64. Fixes from the application audit, step 5, part 4: tests through the screens — 25 Dec 2026

- ✅ **Journeys** (`e2e/journeys`, in CI on every change to these parts): a buyer adds a flat and books; the lead adds an inspector; operations record the payment and plan the visit; the inspector does the checklist on a phone with a photo; QA sends it back; the inspector corrects it; QA approves and writes the report; operations deliver it; the buyer reads it with the photo. Then sign-ins that outlast their tokens, and a board with 150 jobs. On the production builds, the real API and PostgreSQL. A stand-in signs people in: it follows Keycloak's one-time refresh tokens.
- ✅ **Scheduling works at the first try.** Found by the journey: the form showed an inspector as chosen but sent none when the list arrived after the form.
- ✅ **Staff can write their own checklist in production.** The first checklist was only added with sample data; without it there was nothing to start the next version from.

Run it: `DATABASE_URL=… node journeys/run.mjs` in `e2e/`, with an empty database.

Not done: a vendor's journey from quote to finished project (tested through the API only), and the phone apps.

## 65. Correcting an approved report — 25 Dec 2026

Decided by the owner on 25 Dec 2026 (audit ISS-021): someone says what is wrong and what they suggest, QA accepts or rejects it, and the platform admin sees all of it.

- ✅ **Reporting a mistake**: the owner at the end of their report, staff on the job page. Both say which part, what is wrong and what they suggest.
- ✅ **A message pops up in the staff app** for QA (Accept, Reject, Later) and for the platform admin (to watch, no buttons to decide). The page **Report corrections** keeps every request, QA's decision and the reason; the audit log has each step.
- ✅ **Rejected**: QA must say why; the person who reported it reads the reason, and a customer gets an e-mail (WhatsApp if they chose it).
- ✅ **Accepted**: QA corrects a copy while the customer keeps seeing the approved report. The usual checks apply, and QA writes what changed. The corrected report shows that note at the top, in the PDF and in the Passport; the customer is told by e-mail and on their phone. The old version is kept.
- ✅ A report with a mistake waiting cannot be delivered. A report that a newer inspection has replaced cannot be corrected.
- ✅ Requests are part of the customer's data export and of account deletion. No database change: they are kept with the report.

👤 At deployment: two more WhatsApp templates to have approved by Meta, `pi_report_corrected` and `pi_correction_declined`.

Not done: reporting a mistake from the customer's phone app and the v0 site (both show the corrections). QA may decide on a request they made themselves; it is recorded who did both.

## 66. Circuit breakers, and the plan for the microservices — 25 Dec 2026

SSOT 74 and A.42. Step 1 of `docs/architecture/microservices-plan.md`.

- ✅ **An outside service that keeps failing is paused** for 30 seconds, then tried with one call: AI, file storage, online payment, e-mail, WhatsApp, phone notifications, staff accounts, the virus check and the sign-in keys (5 seconds). People get an answer at once instead of waiting up to a minute.
- ✅ **Nothing becomes untrue**: a file that was not checked is never "clean", a payment link that was not made is an error.
- ✅ **Messages are not lost while a provider is paused**: they are sent later, per channel, so nobody gets the e-mail twice because WhatsApp was down.
- ✅ **Visible**: "Not answering" on the Integrations page, the metric `pi.service.paused` and an alert.
- ✅ Decided: the microservices are completed; the Studio becomes its own service in TypeScript (ADR-006).

Not done: a separate limit on how many slow AI calls may run at once (bulkhead).

## 67. A safe base for the microservices — 25 Dec 2026

Step 2 of `docs/architecture/microservices-plan.md` (audit ISS-028). Nothing live uses these services yet.

- ✅ **Gateway on .NET 10** (long-term release; free updates for .NET 8 ended on 10 Nov 2026).
- ✅ **Java services on Spring Boot 4.2.1** with Jackson 3. Not 4.0, whose free updates end on 31 Dec 2026; those for 4.2 run until 31 Dec 2027. The JSON of the API stays as it was (`use-jackson2-defaults`).
- ✅ **A test that starts each Java service on a real database**, written on the old version first. Until now nothing checked that they start.
- ✅ **Time limits and circuit breakers** in the gateway and in every service that calls another (`backend/microservices/README.md`).

Not done: the gateway tells nobody that a service is paused except in its log and answers.

## 68. Both backends behave the same — 25 Dec 2026

Step 3 of `docs/architecture/microservices-plan.md`. Users still get everything from the monolith.

- ✅ **One comparison for both** (`backend/microservices/compare`): about 270 requests go to the monolith and to the services, on every change to either. The first run found 1 of 86 operations the same; now all 86 are, with the audit log. Six small differences are listed with their reasons in `known-differences.json`.
- ✅ **What the audit had fixed only in the monolith is now in the services too**: one record per payment and full amounts only, money that does not fit a booking, a returned inspection opens again with what to correct, photos must really have arrived, files are checked before use, each buyer has their own record of the same home, repeated requests do nothing twice, opening a customer's papers is written down, lists in pages, one error format.
- ✅ **Sample jobs and inspectors are gone from new service databases** (they were in the first migrations). Untouched ones are removed from existing databases; one that was worked on stays.
- ✅ **Found on the way**: a new installation could take five minutes to notice a kind of event for the first time, and the readers of events in three services stopped for good when the database was away for a moment. Both fixed.
- ✅ **The staff property page gets only what it shows** (monolith and services): job, document and case lists without phone numbers, notes and messages.

Not done: 106 operations have no service yet (steps 4 to 6). Speed was not compared (step 7).

## 69. The core in the services, part 1: Passport and report PDF — 25 Dec 2026

Step 4 of `docs/architecture/microservices-plan.md`. 100 of 192 operations are now in a service, and all 100 answer the same as the monolith.

- ✅ **Passport** in property-service: owner entries and their check by staff, shared links, corrections. Data export, account deletion and merging two records include them.
- ✅ **Report PDF** in property-service: the same bytes as the monolith's, held by `packages/domain/test/vectors/report-document.json`.
- ✅ **Fixed for customers now**: a rounded amount lost its last zeros, so ₹99,600 was shown as "₹1k" and ₹19,500 as "₹2k" in reports and screens. The calculation behind it was right.
- ✅ **Gateway**: shared links, app version checks, page error reports and the image worker no longer need a sign-in there. CI compares the gateway's open addresses with the contract.

Not done in step 4: the buying decision (2), report corrections (6), AI help for staff (4), evidence parts and thumbnails (4), cost library (3), page error reports (1) and phone apps (4).

## 70. The core in the services, part 2: buying decision and report corrections — 25 Dec 2026

Step 4 of `docs/architecture/microservices-plan.md`. 108 of 192 operations are now in a service.

- ✅ **Buying decision** in property-service: the buyer's purchase figures, total cost, negotiation view, unknowns and the decision record. Only the owner of the property sees them; they are in no event or audit entry. Data export, account deletion and merging two records include them. The rules are held to the monolith's by `packages/domain/test/vectors/decision.json`.
- ✅ **Report corrections** in inspection-service, the customer's two addresses included, because requests are kept with the report: report a mistake, QA accepts or rejects, a copy is corrected, the corrected report is published with a note. The approved version is always kept. A report with a request waiting cannot be delivered.
- ✅ **Fixed in the monolith**: after two records were merged, the empty figures of the duplicate were still counted in the data export and the deletion plan.

Not done in step 4: AI help for staff (4), evidence parts and thumbnails (4), cost library (3), page error reports (1) and phone apps (4).

**Decided on 26 Dec 2026 and built for customers: see section 75.** Until then: **on hold (owner, 25 Dec 2026): account deactivation and deletion.** The owner has a full plan and wants to be reminded at the end of the build. Nothing changes until then. Noted so far: accounts of everyone without a sign-in for 90 days are deactivated and then soft deleted, with name, contact details, address, reports, payments and audit log kept; not while a pass or yearly plan is valid (the app has neither yet). Legal check: deletion that the person asks for must stay real erasure (DPDP Act 2023, sections 8(7) and 12; App Store guideline 5.1.1(v)); to be confirmed by a lawyer.

## 71. The core in the services, part 3: uploads in parts, thumbnails, cost library, page errors — 26 Dec 2026

Step 4 of `docs/architecture/microservices-plan.md`. 116 of 192 operations are now in a service.

- ✅ **Uploads in parts** in evidence-service: files up to 200 MB (inspection videos) in 5 MiB parts that go on after a break, on this server's disk or any S3-compatible storage. The joined file is checked piece by piece (size, checksum, real kind, viruses), so a large video is never held in memory.
- ✅ **Thumbnails** in evidence-service: the phone's small JPEG, checked like any file.
- ✅ **Uploads nobody finished** are deleted after 7 days in evidence- and document-service, as in the monolith.
- ✅ **Two changes to one evidence record at once**: the second is refused instead of silently winning.
- ✅ **Cost library** and **page error reports** in document-service. The rules are held to the monolith's by `packages/domain/test/vectors/costs.json`. The starter rates for demos stay in the monolith only.
- ✅ **S3 upload links** of the services sign the size too, as the monolith's do.
- ✅ **Fixed in the monolith**: photos and videos in a customer's report were in a random order; now in the order they arrived.

Not done in step 4: AI help for staff (4) and phone apps (4).

## 72. The core in the services, part 4: phone apps and AI help for staff — 26 Dec 2026

Step 4 of `docs/architecture/microservices-plan.md` is complete: 124 of 192 operations are in a service. What is left are the partners (29, step 5) and the Design Studio (39, step 6).

- ✅ **Phone apps** in notification-service, which now has its own database: supported app versions, and the phones people sign in on (check-in, list, remove). Data export and account deletion include them.
- ✅ **AI help for staff**: reading a document, wording a report, checking a photo. Only ai-service knows the model provider and its key. It checks the release and the answer, and logs the call without its content; the service that owns the record checks who may ask and keeps the result.
- ✅ **The customers' assistant** in ai-service has the monolith's current prompt and answer checks (it still had the first ones).
- ✅ **One set of prompts**: ai-service gets them, their versions and the release record generated from the monolith's code, so an evaluation passed once counts for exactly the same words in both.
- ✅ **The comparison covers AI**: a stand-in model answers by fixed rules, with a fingerprint of the question it got.
- ✅ **Fixed in the monolith**: deleting a customer's documents left what the AI had read in them (names, addresses, amounts), and a phone the customer had removed kept their account id. AI help is not released, so no customer's data was affected by the first.

Still off everywhere: AI help and the assistant, until each passes its evaluation with a chosen model. The services do not send e-mail, WhatsApp or phone notifications yet (they log them); that comes before the switch (step 7).

## 73. Partners in the services — 26 Dec 2026

Step 5 of `docs/architecture/microservices-plan.md` is complete: 153 of 192 operations are in a service. What is left is the Design Studio (39, step 6) and the preparation of the switch (step 7).

- ✅ **Vendors, quote requests, quotes and projects** (29 operations) in document-service, in their own database (ADR-005): registration and the five separate states, checks by staff, leads without the customer or our estimate, quotes, acceptance, milestones, invoices, disputes, completion and warranty. The rules are held to the monolith's by `packages/domain/test/vectors/vendors.json`.
- ✅ **Between services**: confirmed work joins the Passport through an event, once and as owner reported. A shared photo and the contact for an accepted quote are asked from the service that owns them. Merging two records of a home takes requests and projects along.
- ✅ **Privacy**: the data export and account deletion include vendor work. An open project holds a deletion; after it, the vendor keeps the record without the customer's name and contact.
- ✅ **Vendors' own sign-in** at the services' gateway: a token from the partners' Keycloak gives the vendor role and nothing else, whatever it claims.
- ✅ **Fixed in the services**: a vendor manager could not sign in at the gateway, nor be given that role there.
- ✅ **Fixed in the monolith**: work confirmed between midnight and 5:30 in the morning got a warranty and a Passport date of the day before (UTC instead of India).

Quotes for designs (2 operations) come with the Studio in step 6. No message is sent to vendors or customers about quotes yet, on either side.

## 74. The Design Studio in its own service — 26 Dec 2026

Step 6 of `docs/architecture/microservices-plan.md` is complete: all 192 operations are in a service. The Studio stays closed (`STUDIO_ENABLED`) on both sides. What is left is step 7, the preparation of the switch.

- ✅ **design-service** (TypeScript, ADR-006): designs and versions, chat, parts and cost, photos, photo-quality images and their worker, and the product catalogue. It runs the monolith's own modules, so there is one copy of the code.
- ✅ **The four connections**: the property report (property- and inspection-service, asked each time, no copy kept), the cost library, makers' quotes (document-service) and privacy. When another service is away the design still opens; what cannot be known is said, never guessed.
- ✅ **Quotes for a design** in document-service: design-service checks the request and gives the chosen parts, never the plan or the design's name.
- ✅ **AI in the chat** through ai-service, which alone has the provider's key and counts the use. Released for exactly the same prompt as in the monolith, or not at all.
- ✅ **Privacy**: the data export and account deletion include designs, photos and images.
- ✅ **The comparison** sends about 120 more requests, with the Studio open on both sides: a 3D file, a picture, the image worker, a quote for parts of a design.

Not done here: the image worker with the services on a real machine, and any real AI model.

**Found by the comparison, and fixed in both:** PostgreSQL gives stored JSON back with its fields in its own order, and a few checks compared the text of it. So a new price alone sent a published product back to be checked, an AI document review accepted as it was could be logged as edited, and the chat could not see that a floor already had the finish asked for. They now compare the values (`@pi/domain/same`).

## 75. Unused accounts and the locked archive — 26 Dec 2026

Decided by the owner on 26 Dec 2026 (the plan that was on hold in section 70). Built for customers, vendors and staff in the monolith; **switched off** (`ACCOUNT_LIFECYCLE_ENABLED`) until the owner turns it on. Rules and their tests: `packages/domain/src/accounts.ts`.

- ✅ **Deactivated after 90 days without a sign-in, deleted 1 year later.** Warnings by e-mail 30 and 7 days before, and 48 hours before a deletion, then a message when it happened. Without its warning nothing happens; one that goes out late moves the date. Signing in opens the account again.
- ✅ **Nothing is sent or done while something is open**: a booking, a case, a vendor project, or a paid plan (`paidUntil`; the platform sells no pass or yearly plan yet).
- ✅ **The time starts when this is switched on**, also for customers from before.
- ✅ **Locked archive** for every deletion: name, contact details and address for 1 year; name and contact details of paid bookings for 8 financial years. Each part is erased by itself. Only a security admin opens it (`privacy.archive`), with a reason; who looked is saved before anything is shown.
- ✅ **A request to delete is confirmed by e-mail**, and so is the deletion.
- ✅ **Vendors**: the same periods. A deactivated vendor gets no leads until somebody signs in. An open project or a waiting quote stops everything; a running warranty stops the deletion. Deleting erases the profile and the uploaded checks; customers keep their projects, invoices and the business name.
- ✅ **Staff**: locked in Keycloak after 90 days, with the same warnings, because staff can see customers' data. Only an admin opens the account again (Staff page). Never deleted by itself, and the last platform admin is never locked. Needs `STAFF_ADMIN_CLIENT_SECRET`.
- ✅ **Sign-ins are removed from Keycloak after a deletion**, for customers and vendors, and tried again when Keycloak is away. Not when the sign-in was used for a new account in the meantime: staff look at that. Works also while the rest is switched off; without the realm's client secret, staff do it and record it.
- ✅ **Vendors can ask for deletion themselves** (partner portal, Business profile), see what goes and what stays, and take the request back. Staff carry it out on the same page as customers' requests. Works also while the rest is switched off.
- ✅ Staff app, Privacy requests: accounts that could not be warned or are held, deactivated accounts, the archive.
- ✅ Logs stay as they are (owner's decision).

- ✅ **The same in the microservices** (26 Dec 2026): `account-service` runs the monolith's accounts module, document-service keeps the requests and the vendors, the gateway says who used their account and takes the audit entries. All 200 operations are in a service.

- ✅ **Vendors can download their data** (partner portal, Business profile): profile, quotes, projects and the list of their files, without customers' contact details.

Not done: with Kong instead of our gateway nobody says who used their account, so the rules must stay switched off there.

👤 Before switching it on: an e-mail provider; a lawyer's answer on the periods, on names in the audit log and on addresses in reports; the privacy notice must say all this. Nightly backups keep erased data up to 35 days longer.

## 76. Redis for sessions, request limits and caching — 26 Dec 2026

Asked for by the owner; the SSOT recommends it. Decision and limits: ADR-007. Optional (`REDIS_URL`): without it everything works as before.

- ✅ **Sign-in sessions of all five web apps** are kept in Redis, encrypted; the browser holds only a random id. Signing out ends the session at once in every copy of a website, and the copies share one token refresh. While Redis is away people are asked to try again; nobody is signed out.
- ✅ **Request limits** are counted together by every copy of the API, and now also by every copy of the .NET gateway, which until now each counted by itself.
- ✅ **Cache** for the public site settings and the published product list: 60 seconds, dropped on every change. Bookings always read their prices from the database.
- ✅ **One login per app**: the partner portal cannot read a customer's session, the API can read none. Tested against a real Redis in CI.
- ✅ Docker Compose and Kubernetes (`components/redis`, in the local and production overlays).

Stays in PostgreSQL: records, idempotency keys, audit log, events, payments and the daily AI allowance.

👤 For production: a managed Redis with a standby (or accept some seconds of "try again" when the one in the cluster restarts), and the `pi-redis-secrets` secret. Not measured yet: how much the cache saves; that belongs to the load test (step 7 of the microservices plan).

## 77. The Design Studio is open — 26 Dec 2026

Decided by the owner on 26 Dec 2026. Where earlier sections say "switched off", this replaces it.

- ✅ Open by default on the website and in the API (monolith and design-service), in Docker Compose and in the production setup. `STUDIO_ENABLED=false` closes it again; CI checks both.
- ✅ The customer sites link to it (footer, and the account menu in the Figma site) when `NEXT_PUBLIC_STUDIO_URL` is set.

What customers get without further keys: chat by fixed rules, plans, 3D, parts, lights, photos kept with a design once the virus check is on. Free-form chat needs an AI provider and a passed evaluation; photo-quality images need the image worker; real products and prices need the first catalogue entries and cost rates. Each of these says so on the screen until then.

## 78. Messages: quotes, and the same in the microservices — 26 Dec 2026

First part of step 7 of `docs/architecture/microservices-plan.md`. The monolith keeps serving users (owner, 26 Dec 2026: "Don't switch to microservices yet just check it").

- ✅ **E-mails about quotes**, in the monolith and the services: each invited vendor hears of a new lead (trade and city only, never the customer), the customer of a quote that came in, the vendor of an accepted quote. Nothing is sent about what is no longer true.
- ✅ **notification-service really sends** e-mail, WhatsApp and phone notifications, with the same providers, words and rules as the monolith, because it runs the monolith's module. An event is kept first and told once; when a provider or a service is away, the message waits. It asks for addresses when a message goes out and keeps none.
- ✅ The integrations page of the services shows which providers are connected.

Not done: a customer who asks for a quote on a design and never booked an inspection gets no e-mail, because the platform has no address for them. They see the quote in the Studio.

👤 Needs an e-mail provider and key, and a check with real messages. `STUDIO_APP_URL` makes messages about design quotes point to the Studio.

## 79. Moving the data, and the switch rehearsed — 26 Dec 2026

Second part of step 7. Nothing is switched; the monolith serves users.

- ✅ **`backend/microservices/data-move`** copies every record between the monolith's and the services' databases, in both directions, and can be run again. It refuses to lose a field, to undo work, or to leave messages unsent.
- ✅ **CI rehearses the switch** after the comparison: empty services, the move, every page that was read in the comparison read again on both sides, work in the services, the way back, and everything read again.
- ✅ How a switch and the way back would go: `docs/architecture/microservices-switch.md`.

- ✅ **Load test** (`backend/microservices/compare/load.mjs`): many customers and some staff at once. CI runs it small on both backends and fails when an answer fails. It refuses addresses that are not local unless staging is named.

Not done: the load test on staging, which is what says how many users a real server can serve.

What the first load test found in the services, and what was changed:

- ✅ document-service answered in 700 ms under load, and some answers failed. It now keeps its database connections and works on 16 requests at once (`WEB_WORKERS`, `WEB_THREADS`, `DB_POOL_MAX`).
- ✅ The gateway holds at most 10 database connections instead of 100.
- ✅ Booking or uploading right after adding a home could say "not found" until the event arrived. The service now asks property-service in that moment.

## 80. Fixes from the second audit — 27 Dec 2026

An independent review and a recheck found 23 problems (ISS-035 to ISS-057). Fixed so far:

- ✅ **An inspection can no longer be erased by a second device** (ISS-037). A device says which server copy its draft was made from (`If-Match`), and the server refuses any other. Clocks no longer decide. Both apps begin with the server's copy and never send an untouched one. When the two really differ, the inspector chooses.
- ✅ **The phone app can submit** (ISS-042). A draft with a check-in starts the inspection, also when it was made offline.
- ✅ **One way to submit** (ISS-038): the general job action no longer goes around the completeness and photo checks.
- ✅ **Shared Passport links open without an account** when real sign-in is on (ISS-043). Tested with sign-in on; before, only the development mode was tested.
- ✅ **Sign-in stays on our site** whatever return address is given (ISS-039), another tool's damaged cookie no longer breaks it (ISS-040), and its test no longer fails by chance (ISS-041).
- ✅ **Kubernetes: the web apps can reach their Keycloak** (ISS-044). Labels and network rules did not match; CI now checks that every rule and service finds a pod. Still not tried on a real cluster.
- ✅ **A long database change can finish** (ISS-056): the 15-second limit for requests no longer applies to it, and the API gets 15 minutes to start.
- ✅ **Two bookings at the same moment cannot both go through**, and a limited offer is used no more often than its limit (ISS-036). Tested on PostgreSQL. New table `operations.booking_slots`; nothing reads its content, and it can be dropped to go back.
- ✅ **A second online payment link works** (ISS-045): each has its own reference, as Razorpay asks. Still needs a check with Razorpay's test keys.
- ✅ **Vendor invoices count with their GST** when the agreed price had it in (ISS-049), and the Passport's cost grows with invoices paid after the work was confirmed (ISS-050).
- ✅ **Digital Review is off** until there is a way to do it (ISS-051, owner 27 Dec 2026). An admin can switch it on under Settings; saved settings are not changed by this.
- ✅ **A photo the inspector removed no longer reaches the customer** (ISS-035): a report shows only the photos the submitted inspection lists. The removed file itself is still stored; when to delete it is for the owner and the retention rules.
- ✅ **What could not be assessed reaches QA and the report** (ISS-046). Each system starts with the inspector's coverage and reasons, and a report that says more was assessed cannot be approved.
- ✅ **No ₹0 for repairs that nobody priced** (ISS-047): it says "None priced".
- ✅ **Every text the customer reads is checked for guarantees**, and "professionally verified" needs a completed review by a named professional (ISS-052).
- ✅ **Deleting an account also clears the inspector's copy** of the contact and notes (ISS-048). A test now searches every record for the deleted customer.
- ✅ **A phone's notifications go only to who is signed in on it** (ISS-053): signing out stops them, and a new sign-in takes them over.
- ✅ **Trying again after a lost answer is the same request** (ISS-054) on the web and in the phone apps, so nothing is asked for twice.
- ✅ **Studio customers without a booking get an e-mail when a quote arrives** (ISS-057), at the address they were signed in with. Vendors never see it, and deletion erases it.
- ✅ **The report list leaves old versions in the database** (ISS-055). Measured with 300 reports of 20 versions (101 MB): 229 MB of memory and 403 ms before, 127 MB (no rise) and 75 ms now.
