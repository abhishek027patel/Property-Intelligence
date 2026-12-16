# Partner portal (vendors)

The vendor side of SSOT 37, behind its Partner BFF (SSOT 41). Port 3003. Figma design direction.

- **Sign-in:** vendors use the partner realm `pi-partners`, which has its own Keycloak instance and database (ADR-005). The API gives these tokens only the `vendor` role.
- **Screens:** registration, business profile and documents, the five separate vendor states, leads, quotes, and projects (milestones, invoices, completion, warranty).
- **Rules:** shared with the API through `@pi/domain/vendors`.
- **Without `NEXT_PUBLIC_API_URL`:** the screens show labelled sample data and saving is off.
- **Without `NEXT_PUBLIC_OIDC_ISSUER`:** the portal acts as a development vendor through `X-Actor-*` headers, which only an API running with `AUTH_MODE=dev-header` accepts.

```bash
pnpm dev:partners   # http://localhost:3003
```
