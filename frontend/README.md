# Frontends

Three Next.js 16 apps (React 19, strict TypeScript), sharing rules and sign-in through [`packages/`](../packages), never through copied code or styles.

| App | Port | Who | Design direction |
|---|---|---|---|
| [`figma`](figma) | 3000 | Customers | Figma, pure black, the platform's visual system |
| [`v0`](v0) | 3001 | Customers | v0 export, kept as designed (product owner, 6 Dec 2026) |
| [`workforce`](workforce) | 3002 | Staff and inspectors | Figma direction, dense operational screens |

```bash
pnpm dev              # all three
pnpm dev:figma        # one at a time: dev:figma · dev:v0 · dev:workforce
```

All three work without a backend on labelled sample data. Set these at build time to connect them:

| Variable | Customer apps | Staff app |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8080` | `http://localhost:8080` |
| `NEXT_PUBLIC_OIDC_ISSUER` | `…/realms/pi-customers` | `…/realms/pi-staff` |
| `NEXT_PUBLIC_OIDC_CLIENT_ID` | `pi-customer-web` (default) | `pi-workforce` (default) |

Every app keeps zoom, visible focus and reduced motion; ESLint checks accessibility (jsx-a11y) with zero warnings allowed.
