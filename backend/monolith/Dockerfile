# Build from the repository root:
#   docker build -f backend/monolith/Dockerfile -t pi-backend-monolith .
FROM node:25-alpine AS base
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-workspace.yaml ./
COPY pnpm-lock.yaml* ./
COPY backend/monolith/package.json backend/monolith/

FROM base AS build
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile --filter ./backend/monolith; else pnpm install --filter ./backend/monolith; fi
COPY packages/domain packages/domain
COPY backend/monolith backend/monolith
RUN pnpm --filter ./backend/monolith build

FROM base AS prod-deps
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --prod --frozen-lockfile --filter ./backend/monolith; else pnpm install --prod --filter ./backend/monolith; fi

FROM node:25-alpine AS runner
ENV NODE_ENV=production PORT=8080
WORKDIR /repo/backend/monolith
COPY --from=prod-deps --chown=node:node /repo/node_modules /repo/node_modules
COPY --from=prod-deps --chown=node:node /repo/backend/monolith/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/backend/monolith/package.json ./package.json
COPY --from=build --chown=node:node /repo/backend/monolith/dist ./dist
# Local object storage (evidence files). Mount a volume here so files survive restarts.
RUN mkdir -p /repo/backend/monolith/data/objects && chown -R node:node /repo/backend/monolith/data
VOLUME ["/repo/backend/monolith/data"]
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "--import", "./dist/backend/monolith/src/telemetry.js", "dist/backend/monolith/src/server.js"]
