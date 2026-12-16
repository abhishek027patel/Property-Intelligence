import { clientErrorsRoute } from "@pi/web-auth/client-errors";

/** Browser error reports, forwarded to the API (POST /v1/client-errors) or logged here. See packages/web-auth/src/client-errors.ts. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const env = (name: string) => process.env[name]?.trim() || null;
export const POST = clientErrorsRoute(() => env("API_URL") ?? env("NEXT_PUBLIC_API_URL"));
