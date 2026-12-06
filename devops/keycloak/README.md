# Keycloak (identity provider, ADR-004)

Two realms, imported when Keycloak starts:

| Realm | Users | Clients | Notes |
|---|---|---|---|
| `pi-staff` | Operations, QA, inspector leads, inspectors, admins | `pi-workforce` (web, port 3002), `pi-inspector-mobile` | No self-registration. Authenticator app (TOTP) required at first sign-in. 30-minute idle / 10-hour max sessions. 5 failed sign-ins lock the account for up to 15 minutes. |
| `pi-customers` | Buyers and sellers | `pi-customer-web` (ports 3000, 3001), `pi-customer-mobile` | Self-registration. Email verification is off until email sending is configured. |

All clients are public clients using Authorization Code + PKCE (S256). Access tokens carry the audience `pi-api` and last 5 minutes. Realm roles are the staff roles in `packages/domain/src/access.ts`; the API ignores any staff role in a customer-realm token.

## Run locally

```bash
export KEYCLOAK_ADMIN_PASSWORD='<choose one>'   # never commit it
docker compose -f devops/docker/compose.yaml --profile identity up keycloak
# Admin console: http://localhost:8180/admin  (user: admin)
devops/keycloak/create-staff-user.sh you@example.test operations,qa
```

Then run the API with `AUTH_MODE=oidc OIDC_STAFF_ISSUER=http://localhost:8180/realms/pi-staff` and the workforce app with `NEXT_PUBLIC_OIDC_ISSUER=http://localhost:8180/realms/pi-staff NEXT_PUBLIC_OIDC_CLIENT_ID=pi-workforce NEXT_PUBLIC_API_URL=http://localhost:8080`.

## Production checklist (not done yet)

- Run with `start` (not `start-dev`), a PostgreSQL database, TLS and a real hostname (`auth.<domain>`); add the production redirect URIs.
- Configure SMTP (email verification, password reset), then turn on `verifyEmail` for customers.
- Restrict the staff realm admin console to the office/VPN (SSOT 140.6) and enable admin events for the audit trail.
- Back up the Keycloak database; rotate realm keys on a schedule.
- Keep Keycloak on a supported release (only the latest minor gets security fixes).
