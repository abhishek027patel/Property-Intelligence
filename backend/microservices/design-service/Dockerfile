# Build from the repository root:
#   docker build -f backend/microservices/design-service/Dockerfile -t pi-design-service .
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-workspace.yaml ./
COPY pnpm-lock.yaml* ./
COPY backend/monolith/package.json backend/monolith/
COPY backend/microservices/design-service/package.json backend/microservices/design-service/

FROM base AS build
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile --filter ./backend/monolith --filter ./backend/microservices/design-service; else pnpm install --filter ./backend/monolith --filter ./backend/microservices/design-service; fi
COPY packages/domain packages/domain
# It runs the Studio modules of the monolith (ADR-006); they are compiled into this service.
COPY backend/monolith backend/monolith
COPY backend/microservices/design-service backend/microservices/design-service
RUN pnpm --filter ./backend/microservices/design-service build

FROM base AS prod-deps
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --prod --frozen-lockfile --filter ./backend/microservices/design-service; else pnpm install --prod --filter ./backend/microservices/design-service; fi

FROM node:22-alpine
ENV NODE_ENV=production PORT=8087
WORKDIR /repo/backend/microservices/design-service
COPY --from=prod-deps --chown=node:node /repo/node_modules /repo/node_modules
COPY --from=prod-deps --chown=node:node /repo/backend/microservices/design-service/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/backend/microservices/design-service/package.json ./
COPY --from=build --chown=node:node /repo/backend/microservices/design-service/dist ./dist
# Local-disk storage, shared with evidence-service.
RUN mkdir -p /data/objects && chown node:node /data/objects
USER node
EXPOSE 8087
CMD ["node", "dist/backend/microservices/design-service/src/server.js"]
