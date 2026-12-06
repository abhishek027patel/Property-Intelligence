# Implementation status against the SSOT

Audit date: 6 December 2026 · Baseline: `docs/product/SSOT.md` v2.1 · Repository: `main` (all CI jobs green)

Legend: ✅ done · 🟡 partial · ❌ not started · ⏸ correctly deferred by the plan · 👤 owner / business task (not software)

## 1. Summary

The plan's **first goal** (SSOT 122, 138) is to run 5–30 paid inspections and prove buyers will pay. For that, the software needs: a report you can hand to a customer, an inspector capture tool, intake, and a way to run jobs. All four exist as **working screens on sample data**. What blocks a real pilot is mostly **not code**: the Phase 0 business decisions (👤), plus four software gaps:

1. Frontends are **not connected to the backend** (everything is sample data in the browser).
2. **No sign-in** (dev-header placeholder) — unsafe for real customer data.
3. **No print/PDF report** — Phase 0 needs a deliverable report (SSOT 138.2, 130.8).
4. **No real file storage** — inspector photos stay on the device as thumbnails.

## 2. Phase 0 operating plan (SSOT 77–83, 138) — 👤

| Item | Status |
|---|---|
| City and localities, target customer | 👤 Open |
| Price points (homepage shows hypotheses ₹4,900 / ₹14,900 / ₹6,900) | 👤 Open — to test |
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
| Property submission (intake) | ✅ 6 steps, saved on device | ✅ `POST /v1/properties` | ❌ |
| Inspection booking / purchase | ❌ no booking screen | 🟡 job workflow exists; no customer booking endpoint | ❌ |
| Payment | ❌ | ❌ gateway port only (not configured) | ❌ |
| Report | ✅ digital report; ✅ authoring + approval checks in workforce | 🟡 read model from sample fixture; no report authoring from inspections | ❌ |
| Report print / PDF | ✅ workforce print view (browser PDF) | ❌ | — |
| Evidence, findings | ✅ | 🟡 upload slots (storage not configured) | ❌ |
| Basic cost intelligence | ✅ (sample ranges) | ❌ no estimation logic | ❌ |
| Property Passport basics | ✅ view | ❌ no event writing | ❌ |
| Inspector: jobs, checklist, evidence, findings, offline, submit | ✅ | ✅ drafts + submit with server-side rules | ❌ |
| Inspector: full-size photo upload and sync | ❌ thumbnails only | 🟡 slot API, no storage | ❌ |
| Ops: scheduling, QA, approval, payments/refunds (manual) | ✅ | ✅ | ❌ |
| Ops: inspector management, customer support | 🟡 workforce: inspector workload/quality, schedule, dashboard, audit log; no support inbox | ❌ | — |
| AI: evidence organisation, report drafting, document extraction, image understanding, summarisation | ❌ | 🟡 provider port, routing, grounding, request log; **no model connected** | — |

## 4. Design phases (SSOT 130 priority order)

| Phase | Figma frontend | v0 frontend |
|---|---|---|
| 1 Design system (tokens + components) | 🟡 tokens, ported CSS; no component library or docs | 🟡 own styles |
| 5 Health Report | ✅ (no print version) | 🟡 trust-fixed |
| 18 Inspector capture | ✅ (now in `frontend/workforce`) | ❌ |
| 3 Intake | 🟡 ported nearly verbatim; needs component split and per-step validation | 🟡 |
| 19 Minimal operations | ✅ (now in `frontend/workforce`) | ❌ |
| 4, 6–10 Intelligence, evidence, costs, passport, transform, assistant | ✅ sample data | 🟡 trust-fixed |
| 11 Customer workspace / dashboard | ❌ | 🟡 exists |
| 12 Search and compare | ❌ | 🟡 exists |
| 13 Sign-in and account | ❌ | 🟡 screens only, light theme |
| 14 Responsive audit | 🟡 checked at 1440 / 390 px | ❌ |
| 15 Motion | 🟡 prototype motion + reduced-motion | 🟡 |
| 16 Accessibility + performance audit | ❌ (basics only: labels, focus, zoom) | ❌ |
| 17 Final QA / handoff | ❌ | ❌ |
| 20 AI Designer | ⏸ later (SSOT 137) | ⏸ |

Open product decision: **v0 visual identity** (green accent, light auth pages, Arial) vs SSOT 129 palette.

## 5. Backend and architecture (SSOT 42–56, 116)

| Item | Status |
|---|---|
| Modular monolith with module-owned schemas, outbox, events | ✅ `backend/monolith` |
| Microservices target (gateway, property, inspection, documents, evidence, AI, notifications) | ✅ built, tested, images build |
| Monolith modules: Identity, Payments, Documents, Reports authoring, Passport writes, Cost estimation | ❌ |
| Workspace read model assembled from real data (not a fixture) | ❌ |
| Bounded context design | 🟡 draft (`docs/architecture/bounded-contexts.md`) |
| OpenAPI contract | 🟡 draft; missing assistant, documents, booking, auth endpoints |
| Event schemas (JSON Schema per event) | ❌ names only |
| Database ERD, service boundary spec, AI architecture doc, security doc | ❌ |
| Shared `packages/domain` (types + rules used by frontend and monolith) | ❌ code is copied in two places |
| ADRs | 🟡 ADR-001 monorepo, ADR-002 backend language |

## 6. Security and privacy (SSOT 57–59)

| Item | Status |
|---|---|
| Authentication (OIDC/JWT) | ❌ dev headers only |
| Role checks | 🟡 per endpoint in monolith; gateway forwards roles |
| Scoped permissions, tenant isolation | ❌ |
| Consent capture | 🟡 intake consent field |
| Encryption, key and secrets management | ❌ |
| Audit logging | 🟡 job audit trail only |
| Data retention and deletion, DPDP processes | ❌ |
| Security scanning in CI | ❌ |

## 7. Quality, observability, delivery (SSOT 60–70, 103)

| Item | Status |
|---|---|
| Unit tests (rules, workflow) | ✅ TS (frontend + monolith), Java, Python, Node |
| API tests | ✅ monolith, Django, FastAPI |
| Component, end-to-end, visual regression, accessibility tests | ❌ |
| Contract tests (implementations vs OpenAPI) | ❌ |
| Load / performance tests, performance budgets | ❌ |
| AI evaluation golden dataset and release gates (SSOT 25) | ❌ |
| Lint / static analysis | ❌ |
| Structured logs, correlation ids, health checks | ✅ |
| Metrics and traces (OpenTelemetry), business and AI dashboards | ❌ |
| CI: typecheck, test, build, Docker images | ✅ |
| CI: push images, staging deploy, smoke tests, approval, production | ❌ |
| `pnpm-lock.yaml` committed | ❌ |
| GitHub Actions on Node 20 (deprecated warnings) | 🟡 bump action versions |
| Docker Compose (frontends; microservices stack) | ✅ |
| Kubernetes manifests | 🟡 frontends only; no backend, ingress, TLS, secrets |

## 8. Correctly deferred by the plan (SSOT 85, 115) — ⏸

National marketplace, lending, insurance, contractor workforce, digital twin / scanning hardware, autonomous structural diagnosis, title certification, property management, vendor / professional / enterprise portals, customer mobile app, AI Designer studio, custom-trained models.

## 9. Recommended order for what remains

1. 👤 Phase 0 decisions (Section 2) — they unblock real pilots more than any code.
2. ✅ Print/PDF Health Report and report authoring (workforce app, browser storage). Next: backend Reports module (SSOT 140.8).
3. Connect `frontend/figma` to `backend/monolith` (intake, inspector drafts/submit, ops board, workspace).
4. Sign-in (identity provider) and role-based access — before any real customer data.
5. Object storage for evidence and documents; full-size photo upload with retry.
6. Report authoring: turn an approved inspection into report findings (replaces the fixture).
7. Booking and payment for the "Inspection + Report" product.
8. ✅ `packages/domain` (frontends). Next: monolith imports it; lockfile, lint, contract tests, OpenTelemetry.
9. Engineer-reviewed checklist and defect taxonomy loaded as data.
10. Then: AI provider + evaluation dataset, customer dashboard, accessibility audit, staging deployment.

## 10. Workforce W1 (SSOT 140.5) — 6 Dec 2026

Built in `frontend/workforce` on sample data: dashboard, job board and job page (actions gated by role), schedule, report authoring with approval checks, print/PDF view, inspectors, audit log with CSV export, inspector PWA. Shared rules in `packages/domain` (21 tests).

Not yet: sign-in (identity provider 👤), backend modules for identity, reports, payments, inspectors and `/v1/admin` (SSOT 140.8), connecting the workforce app to the monolith, W2/W3 modules, mobile apps (SSOT 141, waiting on sign-in, storage and developer accounts 👤).
