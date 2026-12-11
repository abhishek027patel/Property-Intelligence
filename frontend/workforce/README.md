# Workforce · staff and inspectors

The staff app (SSOT 140, ADR-003), on port 3002. Every screen shows only what the signed-in role may do; the API enforces the same permissions.

```bash
pnpm dev:workforce                                            # sample data, pick a role in the top bar
NEXT_PUBLIC_API_URL=http://localhost:8080 pnpm dev:workforce  # against the API
```

| Area | Routes |
|---|---|
| Operations | `/` dashboard · `/ops` jobs · `/schedule` |
| Quality and reports | QA per finding in each job · `/reports` authoring with approval checks · print view |
| People | `/inspectors` profiles, capacity, quality signals |
| Customers | `/customers` properties and duplicates · `/documents` review queue · `/support` cases and disputes |
| Platform | `/checklists` versions and approval · `/analytics` funnel, money, AI usage · `/settings` prices and policy versions · `/integrations` · `/privacy` deletion requests · `/audit` log and CSV export |
| Field | `/inspector`: the inspector app (PWA). Works offline, queues full-size photos, syncs and resolves conflicts |

Staff sign in through Keycloak realm `pi-staff` with an authenticator app (TOTP). See [devops/keycloak](../../devops/keycloak).
