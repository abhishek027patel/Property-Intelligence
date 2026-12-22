# Design source map and sample comparison

## Figma frontend — `frontend/figma`

The report workspace was rebuilt on 6 Dec 2026 from the Figma prototype; the homepage and intake were moved in from the earlier Figma sample.

| Route | Status |
|---|---|
| `/properties/[propertyId]/report` | **Built.** Workspace shell (top bar, section rail, property brief) + Health Report |
| `/properties/[propertyId]` | Redirects to `/report` |
| `/properties/[propertyId]/evidence` | **Built.** Evidence library with type filters; each item opens its finding's evidence chain |
| `/properties/[propertyId]/documents` | **Built.** SSOT 21 statuses, document timeline, "What is missing?" checklist |
| `/properties/[propertyId]/costs` | **Built.** Repair ranges by finding, cash-now vs 5-year cost of ownership, negotiation (not a valuation) |
| `/properties/[propertyId]/passport` | **Built.** Lifecycle timeline with verification level per event |
| `/properties/[propertyId]/transform` | **Built.** Condition-led scopes, conceptual before/after (kitchen), step status |
| `/properties/[propertyId]/assistant` | **Built (mocked).** Suggested questions with grounded sample answers; free text returns "not connected" |
| `/` | Homepage (components in `components/home/`, copy in `lib/content/home.ts`) |
| `/properties/new` | 6-step intake (`components/intake/intake-flow.tsx`). With accounts configured: sign-in, creates the property, then booking. `?book=<id>` books for an existing property |
| `/account` | **Built.** My properties: inspection status in customer wording, payment status, open report when delivered |
| `/auth/callback` | Keycloak sign-in return (PKCE) |
| `/account/support` | **Built (W2).** Help & requests: questions, complaints, disputes with visible stages and decision |
| `/account/properties/[id]/documents` | **Built (W2).** Upload documents, review status, what is missing |

How it is built:
- `@pi/domain` (`packages/domain`) — types: `trust.ts` (coverage, verification, issue, confidence bands, INR ranges), `property.ts` (property, systems, findings, evidence, report).
- `lib/sample/sample-property.ts` — the single sample property. `lib/services/property-service.ts` — the data boundary to replace with real APIs.
- `components/workspace/` — shell, rail, property brief, evidence drawer (opens from any finding; Escape closes, focus moves to close button).
- `components/report/` — report view and coverage ring.
- `components/layers/` — Evidence, Documents, Costs, Passport, Transform, Assistant sections.
- `styles/` — `home.css`, `intake.css`, `workspace.css`: subsets of the Figma CSS, scaled to readable sizes. Edit here directly.

Data consistency: all sections read one record (`lib/sample/sample-property.ts` + `sample-records.ts`), so the report, costs, passport and assistant agree. The prototype's tabs contradicted each other (e.g. remediation ₹29k–₹53k on the report vs ₹4.2L–₹6.1L on costs).

Trust changes versus the Figma screen:
- "82 Property health" → **5/6 systems assessed** (Documents limited).
- "78% · Medium–High" → **Medium confidence** with its basis.
- System cards: "88/100" scores → **findings count + coverage** (assessed / limited).
- Each finding shows **verification level** and **issue status** as separate rows.
- "LIVE" / "Analysis current" → **SAMPLE** / "Sample data"; "64 verified" → "64 evidence items".
- Buttons for features not built yet (Share, Download, Plan, Ask) are disabled, not fake.

## Workforce app — `frontend/workforce` (SSOT 140, ADR-003)

Staff screens moved out of the customer app on 6 Dec 2026. Figma design direction (same tokens, dense desktop layout).

| Route | Status |
|---|---|
| `/` | **Built (W1).** Dashboard: jobs by status, ready to schedule, QA queue with report checks, approved-not-delivered, payments and refunds, average turnaround, inspector load |
| `/ops`, `/ops/jobs/[jobId]` | **Built (SSOT Phase 19).** Status board; job page with payment, scheduling, QA per finding, approval (blocked until the report passes its checks), delivery, cancel with refund, notes, audit trail. Actions gated by role |
| `/schedule` | **Built (W1).** 14-day grid by inspector (IST), unassigned row, jobs waiting for a slot |
| `/reports`, `/reports/[jobId]` | **Built (W1).** Report authoring: summary, decision signal, coverage per system with reasons, findings (observation, confidence band + basis, verification, estimate range or quote flag, review). Approval checks from `@pi/domain/report` (also blocks certification/guarantee wording) |
| `/print/reports/[jobId]` | **Built (W1).** Printable report (A4, Save as PDF); DRAFT banner until approved. Light page for paper only |
| `/customers`, `/customers/[propertyId]` | **Built (W2).** Property search; record with jobs, documents, cases; duplicates and merge |
| `/documents` | **Built (W2).** Documents queue: open file, SSOT 21 status, named professional reviewer, notes |
| `/support`, `/support/[caseId]` | **Built (W2).** Requests and disputes; internal notes; SSOT 90 stages; outcome (refund hands payout to operations) |
| `/checklists`, `/checklists/[id]` | **Built (W2).** Versions with taxonomy; draft, submit, return, approve and publish |
| `/inspectors` | **Built (W1).** Workload and QA-derived quality signals as counts, not ratings |
| `/audit` | **Built (W1).** All job audit entries, filter by actor and text, CSV export (formula-safe) |
| `/inspector`, `/inspector/jobs/[jobId]` | **Built (SSOT Phase 18).** Inspector PWA: check-in, 16-item checklist, coverage + reasons, findings with photos, measurements, rooms; offline, saved on the device |

Data stays in the browser (sample) until the backend modules in SSOT 140.8 exist. The role switcher is a placeholder for sign-in.

## History: the original samples (6 Dec 2026)

| | Figma sample (now merged into `frontend/figma`) | v0 sample (now `frontend/v0`) |
|---|---|---|
| Origin | Figma Make prototype (`reference/figma-make/`) | v0 export (`reference/v0/`) |
| Changes | Homepage rebuilt as components; intake and workspace ported nearly as-is; readable type scale; trust fixes on the homepage | Removed Vercel Analytics and v0 icons; re-enabled zoom; nothing else |
| Screens | Homepage, 6-step intake, property workspace (7 tabs, evidence drawer, intelligence panel) | Homepage, dashboard, search, compare, auth, profile, settings, intake, 9 property sub-pages |
| Accent colour | Blue / cyan (matches SSOT 129.2) | Green `#35d08a` replaces blue and cyan (differs from SSOT) |
| Auth pages | — | Light warm-grey theme (differs from the black-first SSOT direction) |
| Font | Inter + JetBrains Mono (served by the app) | Arial |
| Type checking | Strict, errors fail the build | `ignoreBuildErrors: true` kept from the export |

Decision (ADR-001): both directions continue as separate frontends, `frontend/figma` and `frontend/v0`.

## Changes made while porting the Figma homepage

- **Readability:** the Figma export used 4–9px text. All sizes under 20px were mapped to a readable scale (minimum 12px) in `styles/home.css` and `styles/figma-app.css`.
- **Trust semantics (SSOT 10, 129.5):** health score → assessment coverage; percentage confidence → bands; "Verified" → verification levels; costs as INR ranges; five-year cost includes stamp duty; negotiation figure marked "not a valuation"; **Sample data** tags; FAQ about title and structural guarantees.
- **Accessibility:** labelled search input, FAQ with `aria-expanded`, decorative graphics hidden from screen readers, zoom enabled.

## Vendor screens (17 Dec 2026)

No Figma or v0 export covers vendors (SSOT 37). The new screens follow each app's own direction without new colours:
- Partner portal (`frontend/partners`): Figma direction, black canvas.
- Design Studio (`frontend/studio`): designed in Claude (Design canvas, chat-first artboard, approved by the owner on 21 Dec 2026), black canvas with a blue and violet glow on the start screen. Not from Figma or v0.
- Customer quotes: a panel in the Figma costs section; a "Vendor quotes" tab in the v0 cost view.
- Staff: Vendors and Vendor work in the workforce app.

## Known issues still to fix

- v0 trust fixes applied (6 Dec 2026): health scores → systems assessed (x/6), percentage confidence → Low/Medium/High, blanket "Verified" → inspector observed / source checked / on record, "LIVE" → "SAMPLE", document completeness % → documents received.
- v0 still differs from SSOT 129 visually: green accent `#35d08a` instead of blue/cyan, light warm-grey login/account pages, Arial font. **Open question for the product owner** — keep v0's own look or align it to the SSOT palette.
- v0: `ignoreBuildErrors` removed; typecheck passes and is enforced in CI.
- Launch prices ₹2,499 / ₹8,999 / ₹1,999 per year (defaults; admins change them in Settings). Price points remain a Phase 0 test.
- Figma: `intake-flow.tsx` is one large file. Split into components with a typed intake service.
