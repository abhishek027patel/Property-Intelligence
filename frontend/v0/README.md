# Customer web · v0 direction

The customer journey in the v0 design (green accent, light account pages), on port 3001. Its look is kept as exported; since December 2026 it runs on the same API, sign-in and rules as the Figma app.

```bash
pnpm dev:v0
```

| Route | Screen |
|---|---|
| `/` | Home; type an address or link to start |
| `/login` · `/signup` · `/forgot-password` | Hand over to the secure Keycloak pages (no passwords pass through the app) |
| `/dashboard` · `/search` · `/compare` | Your properties and next actions · search · compare 2–4 reports |
| `/properties/new` | Intake → documents → review → book with terms acceptance |
| `/property/[id]/intelligence` | Then `report`, `evidence`, `documents`, `cost`, `decision`, `passport`, `renovation`, `assistant` |
| `/profile` · `/settings?tab=notifications·privacy·security·help` | Account, consents, data export, deletion, security, help requests |

Without a backend it shows the labelled sample at `/property/PI-IND-2026-000184/intelligence`.
