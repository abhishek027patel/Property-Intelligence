import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { isRole, type Role } from "./domain/access.ts";

/** Errors as RFC 9457 problems, with the same fields and words as the monolith's (http/problem.ts). */
export type FieldError = { field: string; code: string; message: string };
export class Problem extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly errors: FieldError[];
  constructor(status: number, code: string, title: string, detail = title, errors: FieldError[] = []) {
    super(detail);
    this.status = status;
    this.code = code;
    this.title = title;
    this.errors = errors;
  }
}
export const notFound = (what: string) => new Problem(404, "not-found", "Not found", `${what} was not found.`);
export const changed = () => new Problem(409, "conflict", "Not allowed in the current state", "This record changed in the meantime. Reload it and try again.");
export const invalid = (errors: FieldError[]) => new Problem(400, "validation", "Request is not valid", "One or more fields are invalid.", errors);

/** The caller, as the gateway passes it from a verified token; this service is reachable through the gateway only. */
export type Actor = { id: string; roles: Role[] };
export type Call = { params: Record<string, string>; query: URLSearchParams; body: Record<string, unknown>; actor: Actor };
export type Answer = { status: number; body?: unknown; headers?: Record<string, string> };
type Access = "public" | "signed-in" | "internal";
type Route = { method: string; pattern: RegExp; access: Access; handle: (call: Call) => Promise<Answer> | Answer };

const header = (req: IncomingMessage, name: string) => { const v = req.headers[name]; return (Array.isArray(v) ? v[0] : v)?.trim() ?? ""; };

function actorOf(req: IncomingMessage): Actor {
  const id = header(req, "x-actor-id");
  const roles = header(req, "x-actor-role").split(",").map((r) => r.trim()).filter((r): r is Role => isRole(r));
  if (!id || !roles.length) throw new Problem(401, "unauthenticated", "Sign in required");
  return { id, roles };
}

/** Service to service, never routed by the gateways; INTERNAL_TOKEN is the second lock. Unset = refused. */
function checkInternal(req: IncomingMessage, token: string): void {
  if (!token) throw new Problem(503, "error", "INTERNAL_TOKEN is not configured");
  const given = Buffer.from(header(req, "x-internal-token")), expected = Buffer.from(token);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Problem(403, "forbidden", "Internal calls only");
}

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += (part as Buffer).length;
    if (size > 100_000) throw new Problem(413, "too-large", "This is too large to send");
    parts.push(part as Buffer);
  }
  if (!size) return {};
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    throw new Problem(400, "invalid-json", "Body is not valid JSON");
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Describes a change for the gateway's audit log, which takes this header out again (X-Audit-Detail, base64url JSON). */
export const auditHeader = (detail: { action: string; entityType: string; entityId: string; before?: unknown; after?: unknown }) => ({
  "x-audit-detail": Buffer.from(JSON.stringify({ before: null, after: null, ...detail })).toString("base64url"),
});

export class Router {
  private routes: Route[] = [];
  private readonly internalToken: string;

  constructor(internalToken: string) {
    this.internalToken = internalToken;
  }

  route(method: string, path: string, access: Access, handle: Route["handle"]): void {
    this.routes.push({ method, access, handle, pattern: new RegExp(`^${path.replace(/\{(\w+)\}/g, "(?<$1>[^/]+)")}$`) });
  }

  readonly listener: RequestListener = (req, res) => void this.answer(req, res);

  private async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const correlationId = header(req, "x-correlation-id");
    try {
      const url = new URL(req.url ?? "/", "http://service");
      const found = this.routes.map((r) => ({ r, m: r.method === req.method ? r.pattern.exec(url.pathname) : null })).find((x) => x.m);
      if (!found?.m) throw notFound("This address");
      if (found.r.access === "internal") checkInternal(req, this.internalToken);
      const actor = found.r.access === "signed-in" ? actorOf(req) : { id: "", roles: [] };
      const params = Object.fromEntries(Object.entries(found.m.groups ?? {}).map(([k, v]) => [k, decode(v)]));
      const out = await found.r.handle({ params, query: url.searchParams, actor, body: req.method === "GET" || req.method === "DELETE" ? {} : await bodyOf(req) });
      res.writeHead(out.status, { ...(out.body === undefined ? {} : { "content-type": "application/json; charset=utf-8" }), ...out.headers });
      res.end(out.body === undefined ? undefined : JSON.stringify(out.body));
    } catch (error) {
      if (!(error instanceof Problem)) console.error(JSON.stringify({ level: "error", msg: "request failed", error: error instanceof Error ? error.name : "unknown" }));
      const p = error instanceof Problem ? error : new Problem(500, "internal", "Something went wrong", "Please try again.");
      res.writeHead(p.status, { "content-type": "application/problem+json" });
      res.end(JSON.stringify({ type: `https://docs.property-intelligence.local/problems/${p.code}`, title: p.title, status: p.status, detail: p.message, ...(correlationId ? { correlationId } : {}), ...(p.errors.length ? { errors: p.errors } : {}) }));
    }
  }
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw notFound("This address");
  }
}
