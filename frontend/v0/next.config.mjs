import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** @type {import('next').NextConfig} */
const nextConfig = {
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
