/** @type {import('next').NextConfig} */
const nextConfig = {
  // v0 sample: the original export ignored type errors. Kept for now so the sample builds as exported;
  // remove before any v0 code is promoted into production (see AGENTS.md).
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
}

export default nextConfig
