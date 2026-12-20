import path from "node:path";
import type { NextConfig } from "next";

/**
 * Security headers (enterprise readiness, 16 Dec 2026). The browser talks only to this app: the API is reached through
 * its /bff route on the same origin. Files are uploaded straight to storage through signed URLs (the API's storage
 * route or an S3-compatible bucket), so connect-src also allows HTTPS hosts; set CSP_UPLOAD_ORIGINS at build time
 * (space-separated origins, e.g. "https://api.example.com https://bucket.s3.ap-south-1.amazonaws.com") to allow only those. Next.js needs inline scripts and styles for hydration;
 * nonces would make every page dynamic. Development also needs eval for fast refresh.
 * The same list is in each frontend's config (frontend/figma, frontend/v0, frontend/workforce); keep them in step.
 */
const dev = process.env.NODE_ENV !== "production";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  `connect-src 'self' ${process.env.CSP_UPLOAD_ORIGINS?.trim() || "https:"}${dev ? " http://localhost:*" : ""}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https:",
  "frame-ancestors 'none'",
].join("; ");
const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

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
  /** App-link files must live under /.well-known (served by app/well-known route handlers). */
  async rewrites() {
    return [
      { source: "/.well-known/assetlinks.json", destination: "/well-known/assetlinks" },
      { source: "/.well-known/apple-app-site-association", destination: "/well-known/apple-app-site-association" },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
