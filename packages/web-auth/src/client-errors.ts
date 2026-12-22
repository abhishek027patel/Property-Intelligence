/**
 * Browser error reporting without a vendor (enterprise readiness, 16 Dec 2026).
 *
 * The browser sends a short, scrubbed report to its own app (POST /client-errors). The app forwards it to the API
 * (POST /v1/client-errors), which logs it as one JSON line and counts it in the pi.client.errors metric, so alerts
 * and dashboards see browser failures next to server ones. Any error service (Sentry, Datadog, Grafana) can be fed
 * from those logs or metrics later without changing the apps.
 *
 * Reports never carry personal data on purpose: no query strings, no request bodies, and e-mail addresses and long
 * digit runs (phone numbers, ids) are masked in the message.
 */

export type ClientErrorReport = {
  app: "figma" | "v0" | "workforce" | "partners" | "studio";
  kind: "render" | "global" | "unhandled";
  name: string;
  message: string;
  /** Next.js's digest for server errors: the same value is in the server's log. */
  digest: string | null;
  /** The page path only (no query string or hash). */
  path: string;
};

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** Masks what could identify a person: e-mail addresses and runs of 6+ digits. */
export function scrub(text: string): string {
  // Word by word, without a backtracking pattern: a word with "@" followed later by "." is treated as an address.
  const isEmail = (word: string) => {
    const at = word.indexOf("@");
    return at > 0 && word.indexOf(".", at + 2) > at + 1 && word.indexOf(".", at + 2) < word.length - 1;
  };
  return text
    .split(/(\s+)/)
    .map((word) => (isEmail(word) ? "[email]" : word))
    .join("")
    .replace(/\d{6,}/g, "[number]");
}

/** Validates and cleans a report from the browser; null if it is not one. */
export function cleanReport(input: unknown): ClientErrorReport | null {
  if (typeof input !== "object" || input === null) return null;
  const r = input as Record<string, unknown>;
  if (r.app !== "figma" && r.app !== "v0" && r.app !== "workforce" && r.app !== "partners" && r.app !== "studio") return null;
  if (r.kind !== "render" && r.kind !== "global" && r.kind !== "unhandled") return null;
  const path = clip(r.path, 200).split(/[?#]/)[0] ?? "";
  return {
    app: r.app,
    kind: r.kind,
    name: scrub(clip(r.name, 80)) || "Error",
    message: scrub(clip(r.message, 300)),
    digest: typeof r.digest === "string" && /^[\w-]{1,64}$/.test(r.digest) ? r.digest : null,
    path: path.startsWith("/") ? scrub(path) : "/",
  };
}

/** In the browser: send a report, best effort (never throws, never blocks the page). */
export function reportClientError(app: ClientErrorReport["app"], kind: ClientErrorReport["kind"], error: unknown): void {
  try {
    const e: Error & { digest?: string } = error instanceof Error ? error : new Error(String(error));
    const report = cleanReport({ app, kind, name: e.name, message: e.message, digest: e.digest ?? null, path: window.location.pathname });
    if (!report) return;
    const body = JSON.stringify(report);
    if (!navigator.sendBeacon?.("/client-errors", new Blob([body], { type: "application/json" }))) {
      void fetch("/client-errors", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
    }
  } catch {
    // Reporting must never cause another error.
  }
}

/**
 * The app's POST /client-errors route: forwards a cleaned report to the API, or logs it here if the API cannot be
 * reached. Answers 204 either way, so the browser never retries.
 */
export function clientErrorsRoute(apiUrl: () => string | null): (request: Request) => Promise<Response> {
  return async (request) => {
    const done = new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
    const text = await request.text().catch(() => "");
    if (text.length > 4_000) return done;
    let report: ClientErrorReport | null = null;
    try {
      report = cleanReport(JSON.parse(text));
    } catch {
      return done;
    }
    if (!report) return done;
    const base = apiUrl();
    const forwarded = base
      ? await fetch(`${base.replace(/\/$/, "")}/v1/client-errors`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": request.headers.get("x-forwarded-for") ?? "" },
          body: JSON.stringify(report),
          signal: AbortSignal.timeout(2_000),
        }).then((r) => r.ok, () => false)
      : false;
    if (!forwarded) console.error(JSON.stringify({ level: "error", msg: "client error", ...report }));
    return done;
  };
}

/** In the browser: report errors outside React rendering (event handlers, promises), at most 5 per page load. */
export function listenForErrors(app: ClientErrorReport["app"]): () => void {
  let sent = 0;
  const report = (error: unknown) => {
    if (sent >= 5) return;
    sent += 1;
    reportClientError(app, "unhandled", error);
  };
  const onError = (event: ErrorEvent) => report(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) => report(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
