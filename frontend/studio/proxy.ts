import { NextResponse } from "next/server";

/**
 * The Studio's switch (SSOT 137.1). Open since 26 Dec 2026 (owner). STUDIO_ENABLED=false closes it: every address then
 * answers 404 as if the app did not exist. Read on the server at runtime, so it needs no new build.
 * The API has the same switch. /healthz stays reachable for the platform's health checks.
 */
export function proxy() {
  if (process.env.STUDIO_ENABLED !== "false") return NextResponse.next();
  return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

export const config = { matcher: ["/((?!healthz$).*)"] };
