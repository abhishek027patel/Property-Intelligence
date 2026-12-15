import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Shared TypeScript packages from the monorepo (domain rules, sign-in, API client).
  transpilePackages: ['@pi/domain', '@pi/web-auth', '@pi/web-motion'],
  // Type errors fail the build (ignoreBuildErrors from the v0 export was removed once typecheck passed).
  images: {
    unoptimized: true,
  },
  // Self-contained server for the Docker image (devops/docker/frontend.Dockerfile).
  output: 'standalone',
  // Monorepo: trace dependencies from the repository root.
  outputFileTracingRoot: repoRoot,
}

export default nextConfig
