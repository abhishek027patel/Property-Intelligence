# Build from the repository root:
#   docker build -f backend/microservices/account-service/Dockerfile -t pi-account-service .
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-workspace.yaml ./
COPY pnpm-lock.yaml* ./
COPY backend/monolith/package.json backend/monolith/
COPY backend/microservices/account-service/package.json backend/microservices/account-service/

FROM base AS build
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile --filter ./backend/monolith --filter ./backend/microservices/account-service; else pnpm install --filter ./backend/monolith --filter ./backend/microservices/account-service; fi
COPY packages/domain packages/domain
# It runs the accounts module of the monolith; they are compiled into this service.
COPY backend/monolith backend/monolith
COPY backend/microservices/account-service backend/microservices/account-service
RUN pnpm --filter ./backend/microservices/account-service build

FROM base AS prod-deps
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --prod --frozen-lockfile --filter ./backend/microservices/account-service; else pnpm install --prod --filter ./backend/microservices/account-service; fi

FROM node:22-alpine
ENV NODE_ENV=production PORT=8088
WORKDIR /repo/backend/microservices/account-service
COPY --from=prod-deps --chown=node:node /repo/node_modules /repo/node_modules
COPY --from=prod-deps --chown=node:node /repo/backend/microservices/account-service/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/backend/microservices/account-service/package.json ./
COPY --from=build --chown=node:node /repo/backend/microservices/account-service/dist ./dist
USER node
EXPOSE 8088
CMD ["node", "dist/backend/microservices/account-service/src/server.js"]
