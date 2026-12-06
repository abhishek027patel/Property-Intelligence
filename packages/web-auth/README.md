# @pi/web-auth

Shared by `frontend/workforce` (Keycloak realm `pi-staff`) and `frontend/figma` (realm `pi-customers`), ADR-004.

- `oidc` — `createOidcClient({ issuer, clientId, storageKey })`: Authorization Code + PKCE (S256), state and nonce
  checks, tokens in `sessionStorage`, refresh before expiry, sign-out through the realm's end-session endpoint.
- `api` — `createApiClient({ baseUrl, authHeaders })`: JSON calls with `Idempotency-Key` on POST/PUT and RFC 9457
  problem details turned into `ApiError`.

The browser only reads token claims to shape screens; the API verifies every token.
