# One Dockerfile for all three frontends. Build from the repository root:
#   docker build -f devops/docker/frontend.Dockerfile --build-arg APP=figma -t pi-frontend-figma .
#   docker build -f devops/docker/frontend.Dockerfile --build-arg APP=v0    -t pi-frontend-v0 .
#   docker build -f devops/docker/frontend.Dockerfile --build-arg APP=workforce -t pi-frontend-workforce .
# APP is the folder name under frontend/.

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
RUN corepack enable
WORKDIR /repo

# --- Dependencies (cached unless manifests change) ---
FROM base AS deps
COPY package.json pnpm-workspace.yaml ./
COPY pnpm-lock.yaml* ./
COPY frontend/figma/package.json frontend/figma/
COPY frontend/v0/package.json frontend/v0/
COPY frontend/workforce/package.json frontend/workforce/
COPY frontend/partners/package.json frontend/partners/
COPY frontend/studio/package.json frontend/studio/
COPY packages/domain/package.json packages/domain/
COPY packages/design-3d/package.json packages/design-3d/
COPY packages/web-auth/package.json packages/web-auth/
COPY packages/web-motion/package.json packages/web-motion/
# Uses the lockfile when it exists. Commit pnpm-lock.yaml and this becomes reproducible.
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi

# --- Build ---
FROM base AS build
ARG APP
COPY --from=deps /repo /repo
COPY packages packages
COPY frontend/${APP} frontend/${APP}
# Browser settings are compiled into the bundle by Next.js, so they are build arguments. Empty = sample-data mode.
ARG NEXT_PUBLIC_API_URL=""
ARG NEXT_PUBLIC_OIDC_ISSUER=""
ARG NEXT_PUBLIC_OIDC_CLIENT_ID=""
ARG NEXT_PUBLIC_CUSTOMER_APP_URL=""
# The Design Studio's address, for the links on the customer sites. Empty = no links.
ARG NEXT_PUBLIC_STUDIO_URL=""
# Where the browser may upload files (the API's storage route or the bucket); empty = any HTTPS host. See next.config.
ARG CSP_UPLOAD_ORIGINS=""
ENV NEXT_TELEMETRY_DISABLED=1 \
    CSP_UPLOAD_ORIGINS=${CSP_UPLOAD_ORIGINS} \
    NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_OIDC_ISSUER=${NEXT_PUBLIC_OIDC_ISSUER} \
    NEXT_PUBLIC_OIDC_CLIENT_ID=${NEXT_PUBLIC_OIDC_CLIENT_ID} \
    NEXT_PUBLIC_CUSTOMER_APP_URL=${NEXT_PUBLIC_CUSTOMER_APP_URL} \
    NEXT_PUBLIC_STUDIO_URL=${NEXT_PUBLIC_STUDIO_URL}
RUN pnpm --filter "./frontend/${APP}" build

# --- Runtime: Next.js standalone server, non-root ---
FROM node:${NODE_VERSION} AS runner
ARG APP
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    APP=${APP}
WORKDIR /app
COPY --from=build --chown=node:node /repo/frontend/${APP}/.next/standalone ./
COPY --from=build --chown=node:node /repo/frontend/${APP}/.next/static ./frontend/${APP}/.next/static
COPY --from=build --chown=node:node /repo/frontend/${APP}/public ./frontend/${APP}/public
USER node
EXPOSE 3000
CMD ["sh", "-c", "node frontend/${APP}/server.js"]
