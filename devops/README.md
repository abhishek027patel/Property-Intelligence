# DevOps

| Folder | What | Status |
|---|---|---|
| `docker/` | `frontend.Dockerfile` (one file for both frontends, `--build-arg APP=figma` or `v0`) and `compose.yaml` for local runs | Ready |
| `kubernetes/base/` | Namespace, Deployment and Service for each frontend (Kustomize) | Ready, not deployed anywhere |
| `kubernetes/overlays/local/` | Uses locally built images, 1 replica | Ready |
| `../.github/workflows/ci.yml` | Typecheck + build each frontend, build Docker images (not pushed), render Kubernetes manifests | Runs on every push and pull request |

## Run with Docker

```bash
docker compose -f devops/docker/compose.yaml up --build
# Figma frontend: http://localhost:3000   v0 frontend: http://localhost:3001
```

## Run on a local Kubernetes cluster

```bash
docker compose -f devops/docker/compose.yaml build
kind load docker-image pi-frontend-figma:local pi-frontend-v0:local   # only for kind
kubectl apply -k devops/kubernetes/overlays/local
kubectl -n property-intelligence port-forward svc/frontend-figma 3000:80
```

## Not set up yet

- Pushing images to a registry (GitHub Container Registry) and deploying from CI.
- Staging/production overlays, ingress, TLS, secrets management.
- Backend, database, Redis and object storage containers (added with the backend).

The plan says to start with Docker Compose and add Kubernetes when operations need it (SSOT 68). The manifests are here so the path is ready, not because the MVP must run on Kubernetes.
