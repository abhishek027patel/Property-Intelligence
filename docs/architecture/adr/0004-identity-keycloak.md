# ADR-004: Keycloak for staff and customer sign-in

Status: Accepted (product owner, 6 December 2026)

## Context
SSOT 57, 140.6 and 141.5 need: staff sign-in with MFA and per-action roles, customer sign-in with self-registration, and OIDC Authorization Code + PKCE for the Android and iOS apps. SSOT 141.7 left the provider open: self-hosted Keycloak or a managed service (Auth0, AWS Cognito, Clerk).

## Decision
- **Keycloak**, self-hosted. Open source (Apache 2.0), a CNCF incubating project, OIDC/OAuth 2.0/SAML, TOTP and WebAuthn MFA, brute-force protection, admin and event logs, container image and Kubernetes operator. No per-user fees; data stays in our infrastructure (relevant for DPDP).
- **Two realms**: `pi-staff` (no self-registration, authenticator app required, 30-min idle / 10-h sessions) and `pi-customers` (self-registration). A customer-realm token can never carry staff roles: the API gives it the `customer` role only.
- **Public clients with PKCE (S256)** for web and mobile; access tokens last 5 minutes and carry audience `pi-api`.
- **Roles** are realm roles matching `packages/domain/src/access.ts`; permissions are derived from roles in code, so the staff app and the API share one list.
- **API**: `AUTH_MODE=oidc` verifies tokens with `node:crypto` against the realm's JWKS (RS256, PS256, ES256), checking issuer, audience, expiry and not-before. No JWT library added. `dev-header` mode stays for development and tests and is refused in production unless explicitly allowed for sample-data demos.
- **Staff web**: a small PKCE client in `frontend/workforce/lib/auth/oidc.ts` (no library). Tokens are kept in `sessionStorage` and refreshed before expiry.

## Consequences
- We run, patch and back up Keycloak. Only the latest minor release gets security fixes, so upgrades are routine work. Production needs PostgreSQL, TLS, SMTP and a restricted admin console (`devops/keycloak/README.md`).
- Tokens in `sessionStorage` are readable by script on the page. Mitigations: short token lifetime, strict CSP and no third-party scripts in the staff app. A backend-for-frontend with HTTP-only cookies is the upgrade path if the staff app grows.
- Managed alternatives remain possible later: the API depends only on standard OIDC discovery and JWKS.
