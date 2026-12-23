# The image worker (README.md). Build from the repository root:
#   docker build -f workers/render/Dockerfile -t pi-render-worker .
FROM node:22-bookworm-slim AS deps
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY workers/render/package.json workers/render/
COPY packages/domain/package.json packages/domain/
COPY packages/design-3d/package.json packages/design-3d/
RUN pnpm install --prod --frozen-lockfile --filter @pi/render-worker...

FROM python:3.13-slim-bookworm
# What Blender opens on start, also without a screen.
RUN apt-get update && apt-get install -y --no-install-recommends libx11-6 libxrender1 libxfixes3 libxi6 libxkbcommon0 libsm6 libice6 libgl1 libegl1 libxext6 libgomp1 && rm -rf /var/lib/apt/lists/*
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
WORKDIR /repo
COPY workers/render/requirements.txt workers/render/
RUN pip install --no-cache-dir -r workers/render/requirements.txt
COPY --from=deps /repo ./
COPY packages/domain packages/domain
COPY packages/design-3d packages/design-3d
COPY workers/render workers/render
RUN useradd --create-home --uid 1000 worker
USER worker
ENV NODE_ENV=production RENDER_PROGRAM=python3
WORKDIR /repo/workers/render
CMD ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "src/worker.ts"]
