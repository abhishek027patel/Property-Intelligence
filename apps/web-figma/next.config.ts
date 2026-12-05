import type { NextConfig } from "next";

// Type errors fail the build on purpose (the v0 export disabled this; do not re-enable ignoreBuildErrors).
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
};

export default nextConfig;
