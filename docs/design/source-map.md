# Design source map and sample comparison

## Figma frontend — `frontend/figma`

The report workspace was rebuilt on 6 Dec 2026 from the Figma prototype; the homepage and intake were moved in from the earlier Figma sample.

| Route | Status |
|---|---|
| `/properties/[propertyId]/report` | **Built.** Workspace shell (top bar, section rail, property brief) + Health Report |
| `/properties/[propertyId]` | Redirects to `/report` |
| `/ops` | **Built (SSOT Phase 19).** Status board (requested → delivered), needs-action list, cancelled jobs |
| `/ops/jobs/[jobId]` | **Built.** Payment, scheduling and assignment, QA review per finding (approve / request changes with note), approve, return to inspector, deliver, cancel with refund, internal notes, audit trail. Rules in `lib/operations/workflow.ts` (tested); data in this browser until the Operations service exists |
| `/inspector` | **Built (SSOT Phase 18).** Assigned jobs (sample) |
| `/inspector/jobs/[jobId]` | **Built.** Check-in, 16-item checklist, per-item coverage + reason, findings with severity/observation/photos, measurements, room dimensions, review and submit. Saved on the device after every change; works offline; honest that no server exists yet |
| `/properties/[propertyId]/evidence` | **Built.** Evidence library with type filters; each item opens its finding's evidence chain |
| `/properties/[propertyId]/documents` | **Built.** SSOT 21 statuses, document timeline, "What is missing?" checklist |
| `/properties/[propertyId]/costs` | **Built.** Repair ranges by finding, cash-now vs 5-year cost of ownership, negotiation (not a valuation) |
| `/properties/[propertyId]/passport` | **Built.** Lifecycle timeline with verification level per event |
| `/properties/[propertyId]/transform` | **Built.** Condition-led scopes, conceptual before/after (kitchen), step status |
| `/properties/[propertyId]/assistant` | **Built (mocked).** Suggested questions with grounded sample answers; free text returns "not connected" |
| `/` | Homepage (components in `components/home/`, copy in `lib/content/home.ts`) |
| `/properties/new` | 6-step intake, ported nearly verbatim (`components/intake/intake-flow.tsx`) — next to refactor |

How it is built:
- `lib/domain/` — types: `trust.ts` (coverage, verification, issue, confidence bands, INR ranges), `property.ts` (property, systems, findings, evidence, report).
- `lib/sample/sample-property.ts` — the single sample property. `lib/services/property-service.ts` — the data boundary to replace with real APIs.
- `components/workspace/` — shell, rail, property brief, evidence drawer (opens from any finding; Escape closes, focus moves to close button).
- `components/report/` — report view and coverage ring.
- `components/layers/` — Evidence, Documents, Costs, Passport, Transform, Assistant sections.
- `components/ops/` + `lib/operations/` — operations console; job workflow state machine with unit tests.
- `components/inspector/` + `lib/inspection/` — inspector app; completeness rules in `rules.ts` with unit tests (`pnpm test`).
- `styles/` — `home.css`, `intake.css`, `workspace.css`: subsets of the Figma CSS, scaled to readable sizes. Edit here directly.

Data consistency: all sections read one record (`lib/sample/sample-property.ts` + `sample-records.ts`), so the report, costs, passport and assistant agree. The prototype's tabs contradicted each other (e.g. remediation ₹29k–₹53k on the report vs ₹4.2L–₹6.1L on costs).

Trust changes versus the Figma screen:
- "82 Property health" → **5/6 systems assessed** (Documents limited).
- "78% · Medium–High" → **Medium confidence** with its basis.
- System cards: "88/100" scores → **findings count + coverage** (assessed / limited).
- Each finding shows **verification level** and **issue status** as separate rows.
- "LIVE" / "Analysis current" → **SAMPLE** / "Sample data"; "64 verified" → "64 evidence items".
- Buttons for features not built yet (Share, Download, Plan, Ask) are disabled, not fake.

## History: the original samples (6 Dec 2026)

| | Figma sample (now merged into `frontend/figma`) | v0 sample (now `frontend/v0`) |
|---|---|---|
| Origin | Figma Make prototype (`reference/figma-make/`) | v0 export |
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

## Known issues still to fix

- v0 trust fixes applied (6 Dec 2026): health scores → systems assessed (x/6), percentage confidence → Low/Medium/High, blanket "Verified" → inspector observed / source checked / on record, "LIVE" → "SAMPLE", document completeness % → documents received.
- v0 still differs from SSOT 129 visually: green accent `#35d08a` instead of blue/cyan, light warm-grey login/account pages, Arial font. **Open question for the product owner** — keep v0's own look or align it to the SSOT palette.
- v0: `ignoreBuildErrors` removed; typecheck passes and is enforced in CI.
- Pricing (₹4,900 / ₹14,900 / ₹6,900 per year) is a Phase 0 hypothesis.
- Figma: `intake-flow.tsx` is one large file. Split into components with a typed intake service.
