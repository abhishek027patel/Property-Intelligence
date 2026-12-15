# DevOps

| Folder | What |
|---|---|
| [`docker/`](docker) | One Dockerfile for all three frontends (`--build-arg APP=figma·v0·workforce`) and `compose.yaml` with profiles |
| [`kubernetes/`](kubernetes) | Kustomize: frontends, API and Keycloak with probes, disruption budgets and deny-by-default network policies; `local` and `production` (TLS ingress) overlays |
| [`keycloak/`](keycloak) | Realm imports `pi-staff` and `pi-customers`, and a script to create staff users |

## Docker Compose

```bash
docker compose -f devops/docker/compose.yaml up --build                                          # frontends on sample data
docker compose -f devops/docker/compose.yaml --profile backend up --build                        # + API :8080 and PostgreSQL
docker compose -f devops/docker/compose.yaml --profile backend --profile identity up --build     # + Keycloak :8180
```

Frontend settings are compiled into the images, so pass them when building: `CUSTOMER_API_URL`, `CUSTOMER_OIDC_ISSUER`, `WORKFORCE_API_URL`, `WORKFORCE_OIDC_ISSUER` (see the root README's quick start). The microservices stack has its own compose file in `backend/microservices`.

## Kubernetes

```bash
cd devops/kubernetes/overlays/local && for f in postgres api keycloak web; do cp $f.env.example $f.env; done   # then edit
kubectl apply -k devops/kubernetes/overlays/local
```

Production needs the secrets created in the cluster first; [kubernetes/README.md](kubernetes/README.md) has the commands. Secrets are never committed.

## CI/CD

| Workflow | Runs |
|---|---|
| `ci.yml` | Typecheck, tests and builds for every app and service; Docker images; Kong config check; Kubernetes manifests validated with kubeconform |
| `lint.yml` | ESLint and Ruff, zero warnings |
| `security.yml` | CodeQL (4 languages), gitleaks, dependency audit, dependency review on pull requests; weekly |
| `lockfile.yml` | On demand: regenerates `pnpm-lock.yaml` onto the `chore/lockfile` branch |

Not set up yet: publishing images to a registry, a staging environment and deploys from CI.
