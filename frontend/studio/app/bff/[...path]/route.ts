import { createBffHandler } from "@pi/web-auth/bff";
import { redisSessions } from "@pi/web-auth/redis-sessions";

/**
 * Customers sign in with the same account as Property Intelligence (realm pi-customers, SSOT 137.1); each app keeps its own cookie.
 * Sign-in and API proxy on this app's server (backend-for-frontend): tokens stay on the server.
 * Server settings, read at runtime: BFF_SESSION_SECRET (required with sign-in, 32+ characters), OIDC_ISSUER,
 * OIDC_CLIENT_ID, optional OIDC_CLIENT_SECRET and OIDC_INTERNAL_URL, API_URL (may be internal), APP_URL behind a proxy.
 * The NEXT_PUBLIC_* values are the fallbacks so local development needs only those.
 * REDIS_URL (optional) keeps the sessions in Redis, shared by every copy of this app; without it they are in the encrypted cookie.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const env = (name: string) => process.env[name]?.trim() || null;
let handler: ((request: Request) => Promise<Response>) | null = null;
// Development only: a per-process secret, so sessions end when the dev server restarts. Production requires the setting.
const devSecret = process.env.NODE_ENV === "production" ? null : `${crypto.randomUUID()}${crypto.randomUUID()}`;

async function handle(request: Request): Promise<Response> {
  try {
    const redisUrl = env("REDIS_URL");
    handler ??= createBffHandler({
      issuer: env("OIDC_ISSUER") ?? env("NEXT_PUBLIC_OIDC_ISSUER"),
      clientId: env("OIDC_CLIENT_ID") ?? env("NEXT_PUBLIC_OIDC_CLIENT_ID") ?? "pi-customer-web",
      clientSecret: env("OIDC_CLIENT_SECRET"),
      internalUrl: env("OIDC_INTERNAL_URL"),
      apiUrl: env("API_URL") ?? env("NEXT_PUBLIC_API_URL"),
      sessionSecret: env("BFF_SESSION_SECRET") ?? devSecret,
      cookieName: "pi_studio",
      appUrl: env("APP_URL"),
      sessions: redisUrl ? redisSessions(redisUrl) : null,
    });
    return await handler(request);
  } catch (error) {
    console.error(JSON.stringify({ level: "error", msg: "bff", error: error instanceof Error ? error.message : String(error) }));
    return Response.json({ type: "about:blank", title: "Sign-in is not available", status: 503 }, { status: 503 });
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
