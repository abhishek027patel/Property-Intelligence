# @pi/web-auth

Browser sign-in and API access for the web apps (ADR-004). No third-party auth library.

| Import | What |
|---|---|
| `oidc` | `createOidcClient({ issuer, clientId, storageKey })`: Authorization Code + PKCE (S256), state and nonce checks, tokens in `sessionStorage`, refresh before expiry, sign-out through the realm's end-session endpoint |
| `api` | `createApiClient({ baseUrl, authHeaders })`: JSON calls, `Idempotency-Key` on POST/PUT, RFC 9457 problems turned into `ApiError`, `ETag` returned for `If-Match` |
| `customer` | `createCustomerApi(api)`: every customer endpoint (properties, booking, payments, reports, documents, support, privacy, assistant), shared by the Figma and v0 apps |

| App | Realm | Client |
|---|---|---|
| `frontend/workforce` | `pi-staff` | `pi-workforce` |
| `frontend/figma`, `frontend/v0` | `pi-customers` | `pi-customer-web` |

The browser only reads token claims to shape screens. The API verifies every token and every permission.
