# Keycloak (identity provider, ADR-004)

Two realms, each in **its own Keycloak instance with its own database** (ADR-005): customer and staff accounts never share storage, hosts or admin consoles. Partners get a third instance when that side is built.

| Realm | Users | Clients | Notes |
|---|---|---|---|
| `pi-staff` | Operations, QA, inspector leads, inspectors, admins | `pi-workforce` (web, port 3002), `pi-inspector-mobile` | No self-registration. Authenticator app (TOTP) required at first sign-in. 30-minute idle / 10-hour max sessions. 5 failed sign-ins lock the account for up to 15 minutes. |
| `pi-partners` | Vendors (SSOT 37) | `pi-partner-web` (port 3003) | Self-registration; the API gives these tokens only the vendor role, and staff check each business before it gets quote requests. Own Keycloak on :8182 locally. |
| `pi-customers` | Buyers and sellers | `pi-customer-web` (ports 3000, 3001, and 3004 for the Design Studio), `pi-customer-mobile` | Self-registration. Email verification is off until email sending is configured. |

All clients are public clients using Authorization Code + PKCE (S256). Access tokens carry the audience `pi-api` and last 5 minutes. Realm roles are the staff roles in `packages/domain/src/access.ts`; the API ignores any staff role in a customer-realm token.

## Run locally

```bash
export KEYCLOAK_ADMIN_PASSWORD='<choose one>'   # never commit it
docker compose -f devops/docker/compose.yaml --profile identity up keycloak-customers keycloak-staff
# Customers: http://localhost:8180/admin (realm pi-customers). Staff: http://localhost:8181/admin (realm pi-staff). User: admin
devops/keycloak/create-staff-user.sh you@example.test operations,qa
```

Then run the API with `AUTH_MODE=oidc OIDC_STAFF_ISSUER=http://localhost:8181/realms/pi-staff OIDC_CUSTOMER_ISSUER=http://localhost:8180/realms/pi-customers` and the workforce app with `NEXT_PUBLIC_OIDC_ISSUER=http://localhost:8181/realms/pi-staff NEXT_PUBLIC_OIDC_CLIENT_ID=pi-workforce NEXT_PUBLIC_API_URL=http://localhost:8080`.

## Production checklist (not done yet)

- Run each instance with `start` (not `start-dev`), its own PostgreSQL database (`pi_keycloak_customers`, `pi_keycloak_staff`), TLS and its own hostname (`auth.<domain>` for customers, `staff-auth.<domain>` for staff); add the production redirect URIs.
- Configure SMTP (email verification, password reset), then turn on `verifyEmail` for customers.
- Restrict the staff realm admin console to the office/VPN (SSOT 140.6) and enable admin events for the audit trail.
- Back up both Keycloak databases (the nightly backup covers them when their URLs are in the backup secret); rotate realm keys on a schedule.
- Keep Keycloak on a supported release (only the latest minor gets security fixes).

## Admin · Staff (invite staff from the staff app)

The staff app's **Admin → Staff** page invites staff, changes their roles and disables accounts through Keycloak's admin API. The API uses the `pi-staff-admin` client in the `pi-staff` realm. That client can only query and manage users of that realm (plus `view-realm`, to read its roles); it cannot change realm settings.

1. In the Keycloak admin console: **pi-staff → Clients → pi-staff-admin → Credentials**, copy the client secret. Keycloak generates it on import; it is never in this repository. Use **Regenerate** to rotate it.
2. Give it to the API as `STAFF_ADMIN_CLIENT_SECRET` (a secret manager in production).
3. Optional: `STAFF_ADMIN_KEYCLOAK_URL` (defaults to `OIDC_STAFF_INTERNAL_URL`, then `OIDC_INTERNAL_URL`, else the staff issuer's host), `STAFF_ADMIN_REALM` (default `pi-staff`), `STAFF_ADMIN_CLIENT_ID` (default `pi-staff-admin`).
4. For invitation emails, set an SMTP server in **pi-staff → Realm settings → Email**. Without one, the account is still created; the page says the email was not sent, and the person can use **Forgot password** on the sign-in page once mail works, or an admin shares the sign-in link.

New staff set a password and an authenticator app (MFA) at first sign-in. Nobody can remove their own platform admin role, disable themselves, or remove the last active platform admin. Disabling an account also ends its open sessions. Every change is in the audit log.

## Removing sign-ins after a deletion

When a customer's or vendor's data is deleted, the API also deletes their sign-in, with one client per realm that may only manage users of that realm:

| Realm | Client | Setting for its secret |
|---|---|---|
| `pi-customers` | `pi-customer-admin` | `CUSTOMER_ADMIN_CLIENT_SECRET` |
| `pi-partners` | `pi-partner-admin` | `PARTNER_ADMIN_CLIENT_SECRET` |

Copy the secret from **Clients → … → Credentials**, as for staff above. Optional: `CUSTOMER_ADMIN_KEYCLOAK_URL`, `_REALM`, `_CLIENT_ID`, and the same with `PARTNER_ADMIN_`. A realm that was imported before 26 December 2026 does not have the client: create it there with service accounts on and the role `realm-management: manage-users`, nothing else.

Without a secret nothing is removed by itself. The staff app (Privacy requests) then says which user to delete here, and staff record that they did. When Keycloak does not answer, the API tries again every six hours.
