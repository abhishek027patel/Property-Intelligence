# Kubernetes

Kustomize manifests for the customer app (Figma direction), the staff app, the API (`backend/monolith`) and Keycloak.

| Path | What it is |
|---|---|
| `base/` | Deployments, Services, probes, pod disruption budgets, NetworkPolicies (deny by default). No secrets, no ingress. |
| `components/studio/` | The Design Studio and its image worker, not applied until the owner opens them (below). |
| `overlays/local/` | kind / minikube / Docker Desktop: local images, one replica, in-cluster PostgreSQL, Keycloak in dev mode, secrets from git-ignored `*.env` files. |
| `overlays/production/` | TLS ingress (cert-manager; the websites keep each browser on one copy, because a copy shares one sign-in refresh between calls), two replicas of the API and customer app, image tags pinned. |

## The Design Studio

Open since 26 Dec 2026 (`components/studio/`: website, image worker, address, network rules and the API's switch). Before the first deployment:

1. Replace `studio.example.com` in `components/studio/`, and build `pi-frontend-studio` (`devops/docker/frontend.Dockerfile`, `APP=studio`) with the production URLs and `pi-render-worker` (`workers/render/Dockerfile`).
2. Allow the address in the customers' Keycloak: client `pi-customer-web`, redirect URI, web origin and post-logout redirect URI.
3. Create the worker's token, the same for the API and the worker: `kubectl -n property-intelligence create secret generic pi-render-secrets --from-literal=RENDER_WORKER_TOKEN="$(openssl rand -hex 32)"`.
4. Build the customer site with `NEXT_PUBLIC_STUDIO_URL` set to the Studio's address, so that its links show.

To close it, comment out `components/studio` in `overlays/production/kustomization.yaml` and apply with `--prune`; the API then answers 404 to every Studio call, and CI checks that this keeps working. No design is lost.

## Secrets

Secrets are never committed. Create them in the cluster (or with your secret manager, e.g. External Secrets) before applying production:

```sh
kubectl create namespace property-intelligence
# One database and login per business area (ADR-005). Create them once with devops/postgres/create-databases.sh.
kubectl -n property-intelligence create secret generic pi-api-secrets \
  --from-literal=DATABASE_URL_PLATFORM='postgres://pi_platform:…@db-host:5432/pi_platform' \
  --from-literal=DATABASE_URL_PROPERTY='postgres://pi_property:…@db-host:5432/pi_property' \
  --from-literal=DATABASE_URL_PASSPORT='postgres://pi_passport:…@db-host:5432/pi_passport' \
  --from-literal=DATABASE_URL_INSPECTION='postgres://pi_inspection:…@db-host:5432/pi_inspection' \
  --from-literal=DATABASE_URL_OPERATIONS='postgres://pi_operations:…@db-host:5432/pi_operations' \
  --from-literal=DATABASE_URL_REPORTS='postgres://pi_reports:…@db-host:5432/pi_reports' \
  --from-literal=DATABASE_URL_EVIDENCE='postgres://pi_evidence:…@db-host:5432/pi_evidence' \
  --from-literal=DATABASE_URL_DOCUMENTS='postgres://pi_documents:…@db-host:5432/pi_documents' \
  --from-literal=DATABASE_URL_PRIVACY='postgres://pi_privacy:…@db-host:5432/pi_privacy' \
  --from-literal=DATABASE_URL_PARTNERS='postgres://pi_partners:…@db-host:5432/pi_partners' \
  --from-literal=DATABASE_URL_DESIGN='postgres://pi_design:…@db-host:5432/pi_design' \
  --from-literal=DATABASE_URL_CATALOG='postgres://pi_catalog:…@db-host:5432/pi_catalog' \
  --from-literal=OBJECT_STORAGE_SIGNING_KEY="$(openssl rand -hex 32)" \
  --from-literal=OBJECT_STORAGE_BUCKET=… --from-literal=OBJECT_STORAGE_REGION=… \
  --from-literal=OBJECT_STORAGE_ACCESS_KEY_ID=… --from-literal=OBJECT_STORAGE_SECRET_ACCESS_KEY=…
  # optional: LLM_PROVIDER, LLM_API_KEY, RAZORPAY_*, NOTIFY_*, WHATSAPP_*
# One Keycloak per audience, each with its own database (ADR-005).
for aud in customers staff partners; do
  kubectl -n property-intelligence create secret generic pi-keycloak-$aud-secrets \
    --from-literal=KC_DB_URL="jdbc:postgresql://db-host:5432/pi_keycloak_$aud" --from-literal=KC_DB_USERNAME=pi_keycloak_$aud --from-literal=KC_DB_PASSWORD=… \
    --from-literal=KC_BOOTSTRAP_ADMIN_USERNAME=admin --from-literal=KC_BOOTSTRAP_ADMIN_PASSWORD="$(openssl rand -base64 24)"
done
kubectl -n property-intelligence create secret generic pi-web-secrets --from-literal=BFF_SESSION_SECRET="$(openssl rand -hex 32)"
# Redis (sessions, request counters, cache; ADR-007): one login per app. REDIS_PASSWORD_STUDIO only with the Studio.
kubectl -n property-intelligence create secret generic pi-redis-secrets \
  --from-literal=REDIS_PASSWORD_API="$(openssl rand -hex 32)" --from-literal=REDIS_PASSWORD_CUSTOMERS="$(openssl rand -hex 32)" \
  --from-literal=REDIS_PASSWORD_WORKFORCE="$(openssl rand -hex 32)" --from-literal=REDIS_PASSWORD_PARTNERS="$(openssl rand -hex 32)" --from-literal=REDIS_PASSWORD_STUDIO="$(openssl rand -hex 32)"
kubectl -n property-intelligence create configmap pi-keycloak-customers-realm --from-file=devops/keycloak/pi-customers-realm.json
kubectl -n property-intelligence create configmap pi-keycloak-staff-realm --from-file=devops/keycloak/pi-staff-realm.json
kubectl -n property-intelligence create configmap pi-keycloak-partners-realm --from-file=devops/keycloak/pi-partners-realm.json
```

Non-secret settings (issuers, CORS origins, public URLs, storage provider) are in the `pi-api-config` and `pi-keycloak-config` ConfigMaps; the production overlay uses `example.com` placeholders — replace them with your domains.

## Notes

- The API applies database migrations at start-up under a PostgreSQL advisory lock, so replicas can start together.
- With more than one API replica, use `OBJECT_STORAGE_PROVIDER=s3` (any S3-compatible bucket). Local disk only works with one replica.
- The staff app's browser settings (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_OIDC_ISSUER`) are compiled into the image; build it with the production URLs.
- NetworkPolicies assume the ingress controller runs in the `ingress-nginx` namespace. Change the label in `base/policies.yaml` otherwise.
- The production ingress exposes only Keycloak's `/realms` and `/resources` paths; reach the admin console with `kubectl port-forward`.
- CI renders every overlay, and production with the Studio opened, and validates them with kubeconform.
