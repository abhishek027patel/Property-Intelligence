import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // v0 sample: the original export ignored type errors. Kept so the app builds as exported;
  // remove once the v0 frontend passes `pnpm typecheck` (see AGENTS.md).
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // Self-contained server for the Docker image (devops/docker/frontend.Dockerfile).
  output: 'standalone',
  // Monorepo: trace dependencies from the repository root.
  outputFileTracingRoot: repoRoot,
}

export default nextConfig
