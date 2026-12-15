# Customer web · Figma direction

The primary customer app, on port 3000. Pure black canvas, Inter and JetBrains Mono bundled from npm, tokens in `app/globals.css`.

```bash
pnpm dev:figma
```

| Route | Screen |
|---|---|
| `/` | Home |
| `/properties/new` | Intake: property, details, documents, photos, review, book an inspection |
| `/account` | Overview: what needs attention, in progress, reports ready, not booked |
| `/account/search` · `/account/compare` | Search properties, findings, documents and Passport records (`/` or Ctrl/⌘ K) · compare 2–4 reports |
| `/account/support` · `/account/privacy` · `/account/profile` | Help and disputes · consents, data export, deletion · account and security |
| `/account/properties/[id]/documents` | Upload documents and see their status |
| `/properties/[id]/report` | Property workspace: report, evidence, documents, costs, Passport, transform, assistant |
| `/privacy` | Terms and privacy notice (draft until counsel approves) |

Try `/properties/PI-IND-2026-000184/report`, the labelled sample. With `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_OIDC_ISSUER` set, customers sign in with Keycloak and everything uses their own data.
