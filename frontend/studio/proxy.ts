import { NextResponse } from "next/server";

/**
 * The Studio's switch (SSOT 137.1): until the owner opens it, every address answers 404 as if the app did not exist.
 * STUDIO_ENABLED is read on the server at runtime, so opening it needs no new build. Always on in development.
 * The API has the same switch. /healthz stays reachable for the platform's health checks.
 */
export function proxy() {
  if (process.env.STUDIO_ENABLED === "true" || process.env.NODE_ENV === "development") return NextResponse.next();
  return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

export const config = { matcher: ["/((?!healthz$).*)"] };
