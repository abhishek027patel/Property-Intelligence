# @pi/web-auth

Sign-in and API access for the three web apps (ADR-004), using the **backend-for-frontend** pattern recommended for browser apps: tokens never reach browser JavaScript.

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as App server (/bff)
  participant K as Keycloak
  participant A as API
  B->>S: GET /bff/login
  S->>B: redirect to Keycloak (PKCE S256, state, nonce)
  B->>K: sign in (+ authenticator code for staff)
  K->>B: redirect to /bff/callback?code=…
  B->>S: GET /bff/callback
  S->>K: exchange code (server to server)
  S->>B: Set-Cookie: encrypted session, HttpOnly, Secure, SameSite=Lax
  B->>S: /bff/api/v1/… + x-pi-csrf
  S->>A: same request + Authorization: Bearer (refreshed when near expiry)
```

| Import | Runs | What |
|---|---|---|
| `bff` | App server | `createBffHandler(config)` for `app/bff/[...path]/route.ts`: login, callback, session, logout (revokes the refresh token), API proxy. Session sealed with AES-256-GCM (Web Crypto), split across cookies when large |
| `session` | Browser | `createSessionClient({ enabled })`: who is signed in (from `/bff/session`, no tokens), sign-in and sign-out; `CSRF_HEADERS` for writes |
| `api` | Browser | `createApiClient({ baseUrl, authHeaders })`: JSON calls, `Idempotency-Key` on POST/PUT, RFC 9457 problems as `ApiError`, `ETag` for `If-Match` |
| `customer` | Browser | `createCustomerApi(api)`: every customer endpoint, shared by the Figma and v0 apps |

**Protections:** HttpOnly + Secure + SameSite=Lax cookies (`__Host-` prefix over HTTPS); every write needs the `x-pi-csrf` header and a same-origin `Origin`; redirect targets after sign-in must be local paths; the session cookie is encrypted and expires with the refresh token.

**Server settings** (each app, at runtime): `BFF_SESSION_SECRET` (required with sign-in, 32+ characters; development generates a throwaway one), `OIDC_ISSUER`, `OIDC_CLIENT_ID`, optional `OIDC_CLIENT_SECRET` (makes the client confidential) and `OIDC_INTERNAL_URL`, `API_URL` (may be internal), `APP_URL` behind a proxy. The `NEXT_PUBLIC_*` values are fallbacks.

| App | Realm | Client |
|---|---|---|
| `frontend/workforce` | `pi-staff` | `pi-workforce` |
| `frontend/figma`, `frontend/v0` | `pi-customers` | `pi-customer-web` |

The API verifies every token (RS256/PS256/ES256 only) and every permission; claims read in the browser only shape the screens.
