# Kubernetes

Kustomize manifests for the customer app (Figma direction), the staff app, the API (`backend/monolith`) and Keycloak.

| Path | What it is |
|---|---|
| `base/` | Deployments, Services, probes, pod disruption budgets, NetworkPolicies (deny by default). No secrets, no ingress. |
| `overlays/local/` | kind / minikube / Docker Desktop: local images, one replica, in-cluster PostgreSQL, Keycloak in dev mode, secrets from git-ignored `*.env` files. |
| `overlays/production/` | TLS ingress (cert-manager), two replicas of the API and customer app, image tags pinned. |

## Secrets

Secrets are never committed. Create them in the cluster (or with your secret manager, e.g. External Secrets) before applying production:

```sh
kubectl create namespace property-intelligence
kubectl -n property-intelligence create secret generic pi-api-secrets \
  --from-literal=DATABASE_URL='postgres://…' \
  --from-literal=OBJECT_STORAGE_SIGNING_KEY="$(openssl rand -hex 32)" \
  --from-literal=OBJECT_STORAGE_BUCKET=… --from-literal=OBJECT_STORAGE_REGION=… \
  --from-literal=OBJECT_STORAGE_ACCESS_KEY_ID=… --from-literal=OBJECT_STORAGE_SECRET_ACCESS_KEY=…
  # optional: LLM_PROVIDER, LLM_API_KEY, RAZORPAY_*, NOTIFY_*, WHATSAPP_*
# One Keycloak per audience, each with its own database (ADR-005).
for aud in customers staff; do
  kubectl -n property-intelligence create secret generic pi-keycloak-$aud-secrets \
    --from-literal=KC_DB_URL="jdbc:postgresql://db-host:5432/pi_keycloak_$aud" --from-literal=KC_DB_USERNAME=pi_keycloak_$aud --from-literal=KC_DB_PASSWORD=… \
    --from-literal=KC_BOOTSTRAP_ADMIN_USERNAME=admin --from-literal=KC_BOOTSTRAP_ADMIN_PASSWORD="$(openssl rand -base64 24)"
done
kubectl -n property-intelligence create secret generic pi-web-secrets --from-literal=BFF_SESSION_SECRET="$(openssl rand -hex 32)"
kubectl -n property-intelligence create configmap pi-keycloak-customers-realm --from-file=devops/keycloak/pi-customers-realm.json
kubectl -n property-intelligence create configmap pi-keycloak-staff-realm --from-file=devops/keycloak/pi-staff-realm.json
```

Non-secret settings (issuers, CORS origins, public URLs, storage provider) are in the `pi-api-config` and `pi-keycloak-config` ConfigMaps; the production overlay uses `example.com` placeholders — replace them with your domains.

## Notes

- The API applies database migrations at start-up under a PostgreSQL advisory lock, so replicas can start together.
- With more than one API replica, use `OBJECT_STORAGE_PROVIDER=s3` (any S3-compatible bucket). Local disk only works with one replica.
- The staff app's browser settings (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_OIDC_ISSUER`) are compiled into the image; build it with the production URLs.
- NetworkPolicies assume the ingress controller runs in the `ingress-nginx` namespace. Change the label in `base/policies.yaml` otherwise.
- The production ingress exposes only Keycloak's `/realms` and `/resources` paths; reach the admin console with `kubectl port-forward`.
- CI renders every overlay and validates it with kubeconform.
