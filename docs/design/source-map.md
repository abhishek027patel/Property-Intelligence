# Design source map and sample comparison

## Main app — `apps/web`

Started 6 Dec 2026 from the Figma property workspace (Report tab).

| Route | Status |
|---|---|
| `/properties/[propertyId]/report` | **Built.** Workspace shell (top bar, section rail, property brief) + Health Report |
| `/properties/[propertyId]` | Redirects to `/report` |
| `/properties/[propertyId]/evidence`, `documents`, `costs`, `passport`, `transform`, `assistant` | Shown in the rail as "Soon" |
| `/` | Redirects to the sample property until the homepage is moved in |

How it is built:
- `lib/domain/` — types: `trust.ts` (coverage, verification, issue, confidence bands, INR ranges), `property.ts` (property, systems, findings, evidence, report).
- `lib/sample/sample-property.ts` — the single sample property. `lib/services/property-service.ts` — the data boundary to replace with real APIs.
- `components/workspace/` — shell, rail, property brief, evidence drawer (opens from any finding; Escape closes, focus moves to close button).
- `components/report/` — report view and coverage ring.
- `styles/workspace.css` — subset of the Figma CSS used by these components; edit here directly.

Trust changes versus the Figma screen:
- "82 Property health" → **5/6 systems assessed** (Documents limited).
- "78% · Medium–High" → **Medium confidence** with its basis.
- System cards: "88/100" scores → **findings count + coverage** (assessed / limited).
- Each finding shows **verification level** and **issue status** as separate rows.
- "LIVE" / "Analysis current" → **SAMPLE** / "Sample data"; "64 verified" → "64 evidence items".
- Buttons for features not built yet (Share, Download, Plan, Ask) are disabled, not fake.

## The two samples

| | Figma sample (`apps/web-figma`) | v0 sample (`apps/web-v0`) |
|---|---|---|
| Origin | Figma Make prototype (`reference/figma-make/`) | v0 export |
| Changes | Homepage rebuilt as components; intake and workspace ported nearly as-is; readable type scale; trust fixes on the homepage | Removed Vercel Analytics and v0 icons; re-enabled zoom; nothing else |
| Screens | Homepage, 6-step intake, property workspace (7 tabs, evidence drawer, intelligence panel) | Homepage, dashboard, search, compare, auth, profile, settings, intake, 9 property sub-pages |
| Accent colour | Blue / cyan (matches SSOT 129.2) | Green `#35d08a` replaces blue and cyan (differs from SSOT) |
| Auth pages | — | Light warm-grey theme (differs from the black-first SSOT direction) |
| Font | Inter + JetBrains Mono (served by the app) | Arial |
| Type checking | Strict, errors fail the build | `ignoreBuildErrors: true` kept from the export |

Decision still open: which sample becomes the base, or which parts of each to combine. Record the decision as an ADR.

## Figma sample — route map

| Route | Status |
|---|---|
| `/` | Rebuilt as components (`components/home/`), content in `lib/content/home.ts` |
| `/properties/new` | Figma intake, ported nearly verbatim (`components/figma/figma-prototype.tsx`) |
| `/properties/[propertyId]` | Figma workspace, ported nearly verbatim; same sample property for any ID |
| `/inspector/*` | Not started (SSOT Phase 18) |

Target routes use `/properties/[propertyId]/…` (SSOT 128.4).

## Changes made while porting the Figma homepage

- **Readability:** the Figma export used 4–9px text. All sizes under 20px were mapped to a readable scale (minimum 12px) in `styles/home.css` and `styles/figma-app.css`.
- **Trust semantics (SSOT 10, 129.5):** health score → assessment coverage; percentage confidence → bands; "Verified" → verification levels; costs as INR ranges; five-year cost includes stamp duty; negotiation figure marked "not a valuation"; **Sample data** tags; FAQ about title and structural guarantees.
- **Accessibility:** labelled search input, FAQ with `aria-expanded`, decorative graphics hidden from screen readers, zoom enabled.

## Changes made in the Figma intake and workspace

- Realistic-looking reviewer name and registration number replaced with "Sample reviewer".
- "VERIFIED OBJECT" / "VERIFIED DIGITAL IDENTITY" badges replaced with "SAMPLE DATA" / "SAMPLE PASSPORT".

## Known issues still to fix (both samples)

- The workspace still shows a single health score (82 / 100) and percentage confidence (78%, 91%, 72%). Replace with coverage and confidence bands when the workspace is refactored.
- The v0 sample shows health scores on the dashboard and homepage and uses the green accent.
- Pricing (₹4,900 / ₹14,900 / ₹6,900 per year) is a Phase 0 hypothesis.
- `figma-prototype.tsx` is one large file. Split into components with typed services before production.
