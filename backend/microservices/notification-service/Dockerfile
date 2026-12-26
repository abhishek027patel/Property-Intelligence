# Build from the repository root:
#   docker build -f backend/microservices/notification-service/Dockerfile -t pi-notification-service .
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-workspace.yaml ./
COPY pnpm-lock.yaml* ./
COPY backend/monolith/package.json backend/monolith/
COPY backend/microservices/notification-service/package.json backend/microservices/notification-service/

FROM base AS build
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile --filter ./backend/monolith --filter ./backend/microservices/notification-service; else pnpm install --filter ./backend/monolith --filter ./backend/microservices/notification-service; fi
COPY packages/domain packages/domain
# It runs the notifications module of the monolith; they are compiled into this service.
COPY backend/monolith backend/monolith
COPY backend/microservices/notification-service backend/microservices/notification-service
RUN pnpm --filter ./backend/microservices/notification-service build

FROM base AS prod-deps
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --prod --frozen-lockfile --filter ./backend/microservices/notification-service; else pnpm install --prod --filter ./backend/microservices/notification-service; fi

FROM node:22-alpine
ENV NODE_ENV=production PORT=8086
WORKDIR /repo/backend/microservices/notification-service
COPY --from=prod-deps --chown=node:node /repo/node_modules /repo/node_modules
COPY --from=prod-deps --chown=node:node /repo/backend/microservices/notification-service/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/backend/microservices/notification-service/package.json ./
COPY --from=build --chown=node:node /repo/backend/microservices/notification-service/dist ./dist
USER node
EXPOSE 8086
CMD ["node", "dist/backend/microservices/notification-service/src/server.js"]
