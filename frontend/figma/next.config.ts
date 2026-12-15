import path from "node:path";
import type { NextConfig } from "next";

// Type errors fail the build on purpose. Do not enable ignoreBuildErrors.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Shared TypeScript source from packages/domain.
  transpilePackages: ["@pi/domain", "@pi/web-auth", "@pi/web-motion"],
  // Self-contained server for the Docker image (devops/docker/frontend.Dockerfile).
  output: "standalone",
  // Monorepo: trace dependencies from the repository root.
  outputFileTracingRoot: path.join(__dirname, "../.."),
};

export default nextConfig;
