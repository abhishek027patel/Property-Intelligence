import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { redactSharePath } from "./redact.ts";
import { ZodError, type ZodType } from "zod";
import { ProblemError } from "./problem.ts";
import type { Config } from "../config.ts";
import { can, isStaff, knownRoles, type Permission, type Role } from "../domain/access.ts";
import { IdentityUnavailable, OidcVerifier, TokenError } from "../modules/identity/oidc.ts";
import { currentTraceId, recordServerError } from "../platform/metrics.ts";

/** Every request gets a correlation id (SSOT 41, 100); echoed back and logged. */
export function correlationId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header("x-correlation-id");
  const id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  res.locals.correlationId = id;
  res.setHeader("x-correlation-id", id);
  next();
}

/**
 * Security headers on every API response (enterprise readiness, 16 Dec 2026). The API serves JSON and files, never pages:
 * nothing may run, be framed or be sniffed as another type. Responses are not cached unless a route says otherwise
 * (the public site settings do); files downloaded from the API carry their own content type and disposition.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader("content-security-policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader("strict-transport-security", "max-age=63072000; includeSubDomains");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("cross-origin-resource-policy", "same-site");
  res.setHeader("cache-control", "no-store");
  next();
}

/** One JSON log line per request. Never logs bodies (they can contain personal data). */
export function requestLog(req: Request, res: Response, next: NextFunction) {
  const start = process.hrtime.bigint();
  res.locals.traceId = currentTraceId();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    if (process.env.NODE_ENV === "test") return;
    console.log(
      JSON.stringify({ level: "info", msg: "http", method: req.method, path: redactSharePath(req.path), status: res.statusCode, ms: Math.round(ms), correlationId: res.locals.correlationId, traceId: res.locals.traceId ?? undefined }),
    );
  });
  next();
}

export type Actor = {
  id: string;
  name: string;
  /** From the token (or X-Actor-Email in development); used to notify customers. */
  email?: string | null;
  roles: Role[];
  /** Internal callers (payment gateway webhooks, jobs). Only reachable with AUTH_MODE=dev-header today. */
  system?: boolean;
};

export function actorCan(actor: Actor | undefined, permission: Permission): boolean {
  return !!actor && (actor.system === true || can(actor.roles, permission));
}

function devHeaderActor(req: Request): Actor {
  const raw = (req.header("x-actor-role") ?? "customer").split(",").map((r) => r.trim()).filter(Boolean);
  if (raw.length === 1 && raw[0] === "system") return { id: req.header("x-actor-id") ?? "system", name: "System", roles: [], system: true };
  const roles = knownRoles(raw);
  if (roles.length !== raw.length || roles.length === 0) throw new ProblemError(401, "unauthenticated", "Unknown role");
  const id = req.header("x-actor-id") ?? `dev-${roles.join("+")}`;
  return { id, name: req.header("x-actor-name") ?? id, roles, email: req.header("x-actor-email") ?? null };
}

/**
 * Authentication (SSOT 57, 140.6, ADR-004).
 * - AUTH_MODE=oidc: `Authorization: Bearer <access token>` from Keycloak. Staff-realm tokens carry their realm
 *   roles; customer-realm tokens only ever get the customer role, whatever roles they claim.
 * - AUTH_MODE=dev-header: trusts `X-Actor-Id` / `X-Actor-Role` (comma-separated) for development and tests.
 */
export function authenticate(config: Config, verifiers: { staff: OidcVerifier | null; customer: OidcVerifier | null; partner?: OidcVerifier | null } = buildVerifiers(config)) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (config.authMode === "disabled") {
        res.locals.actor = { id: "anonymous", name: "Anonymous", roles: ["operations"] } satisfies Actor;
        return next();
      }
      if (config.authMode === "dev-header") {
        res.locals.actor = devHeaderActor(req);
        return next();
      }
      const header = req.header("authorization") ?? "";
      const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(header)?.[1];
      if (!token) throw new ProblemError(401, "unauthenticated", "Sign in required", "Send an access token in the Authorization header.");
      const issuer = OidcVerifier.peekIssuer(token);
      const verifier =
        issuer === verifiers.staff?.issuer ? verifiers.staff : issuer === verifiers.customer?.issuer ? verifiers.customer : issuer === verifiers.partner?.issuer ? verifiers.partner : null;
      if (!verifier) throw new ProblemError(401, "unauthenticated", "Token issuer is not accepted");
      let claims;
      try {
        claims = await verifier.verify(token);
      } catch (error) {
        if (error instanceof TokenError) throw new ProblemError(401, "unauthenticated", "Invalid or expired token", error.message);
        if (error instanceof IdentityUnavailable) throw new ProblemError(503, "sign-in-unavailable", "Sign-in cannot be checked right now", "Try again in a moment. You are still signed in.");
        throw error;
      }
      // Customer- and partner-realm tokens only ever get their own role, whatever roles they claim.
      const roles: Role[] =
        verifier === verifiers.customer ? ["customer"] : verifier === verifiers.partner ? ["vendor"] : knownRoles(claims.realm_access?.roles ?? []).filter((r) => isStaff([r]));
      const name = claims.name ?? claims.preferred_username ?? claims.sub;
      res.locals.actor = { id: claims.sub, name, roles, email: typeof claims.email === "string" ? claims.email : null } satisfies Actor;
      next();
    } catch (error) {
      next(error);
    }
  };
}

function buildVerifiers(config: Config) {
  const { staffIssuer, customerIssuer, partnerIssuer, audience, internalBaseUrl, staffInternalBaseUrl, customerInternalBaseUrl, partnerInternalBaseUrl } = config.oidc;
  return {
    // Each audience's own Keycloak (ADR-005): staff tokens are only ever checked against the staff instance.
    staff: staffIssuer ? new OidcVerifier({ issuer: staffIssuer, audience, internalBaseUrl: staffInternalBaseUrl ?? internalBaseUrl }) : null,
    customer: customerIssuer ? new OidcVerifier({ issuer: customerIssuer, audience, internalBaseUrl: customerInternalBaseUrl ?? internalBaseUrl }) : null,
    partner: partnerIssuer ? new OidcVerifier({ issuer: partnerIssuer, audience, internalBaseUrl: partnerInternalBaseUrl ?? internalBaseUrl }) : null,
  };
}

/** Allows the request if the actor holds any of these roles. */
export function requireRole(...roles: Role[]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const actor = res.locals.actor as Actor | undefined;
    if (!actor || !(actor.system || actor.roles.some((r) => roles.includes(r)))) return next(new ProblemError(403, "forbidden", "Not allowed for this role"));
    next();
  };
}

/** Allows the request if the actor has any of these permissions (SSOT 140.3: per action). */
export function requirePermission(...permissions: Permission[]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const actor = res.locals.actor as Actor | undefined;
    if (!permissions.some((p) => actorCan(actor, p))) return next(new ProblemError(403, "forbidden", "Not allowed for this role", `Needs ${permissions.join(" or ")}.`));
    next();
  };
}

/** CORS for the browser apps listed in CORS_ORIGINS. */
export function cors(origins: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.header("origin");
    if (origin && origins.includes(origin)) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "Origin");
      res.setHeader("access-control-allow-headers", "authorization, content-type, idempotency-key, x-correlation-id, x-actor-id, x-actor-role, x-actor-name, if-match");
      res.setHeader("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      res.setHeader("access-control-expose-headers", "x-correlation-id, etag, content-disposition, x-next-cursor");
      res.setHeader("access-control-max-age", "600");
    }
    if (req.method === "OPTIONS") {
      res.status(origin && origins.includes(origin) ? 204 : 403).end();
      return;
    }
    next();
  };
}

/**
 * Idempotency (SSOT 100): repeated POST/PUT with the same Idempotency-Key returns the first response.
 * In-memory with a TTL; move to Redis or the database when running more than one instance.
 */
export function idempotency(ttlMs = 24 * 60 * 60 * 1000) {
  const seen = new Map<string, { at: number; status: number; body: unknown }>();
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "POST" && req.method !== "PUT") return next();
    const key = req.header("idempotency-key");
    if (!key) return next(new ProblemError(400, "idempotency-key-required", "Idempotency-Key header is required"));
    const actor = (res.locals.actor as Actor | undefined)?.id ?? "anonymous";
    const cacheKey = `${actor}:${req.method}:${req.originalUrl}:${key}`;
    const now = Date.now();
    for (const [k, v] of seen) if (now - v.at > ttlMs) seen.delete(k);
    const hit = seen.get(cacheKey);
    if (hit) {
      res.setHeader("idempotent-replay", "true");
      return res.status(hit.status).json(hit.body);
    }
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      if (res.statusCode < 500) seen.set(cacheKey, { at: now, status: res.statusCode, body });
      return json(body);
    };
    next();
  };
}

export function parse<T>(schema: ZodType<T>, value: unknown): T {
  try {
    return schema.parse(value);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new ProblemError(
        400,
        "validation",
        "Request is not valid",
        "One or more fields are invalid.",
        error.issues.map((i) => ({ field: i.path.map(String).join("."), code: i.code, message: i.message })),
      );
    }
    throw error;
  }
}

/** Route parameter as a single string (Express 5 types allow string[] for wildcards). */
export function param(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string" || value.length === 0 || value.length > 100) {
    throw new ProblemError(400, "invalid-parameter", `Invalid ${name}`);
  }
  return value;
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(new ProblemError(404, "not-found", "Not found", `No route for ${req.method} ${req.path}`));
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction) {
  const correlation = res.locals.correlationId as string | undefined;
  if (error instanceof ProblemError) {
    res.status(error.status).type("application/problem+json").json(error.toProblem(correlation));
    return;
  }
  if (error instanceof SyntaxError && "body" in error) {
    res.status(400).type("application/problem+json").json(new ProblemError(400, "invalid-json", "Body is not valid JSON").toProblem(correlation));
    return;
  }
  // Body parsers refuse a body that is too large, or was cut off or compressed, with a status of their own.
  const status = error instanceof Error && "type" in error && "status" in error ? error.status : null;
  if (status === 413 || status === 415 || status === 400) {
    const p = status === 413 ? new ProblemError(413, "too-large", "This is too large to send") : new ProblemError(status, "invalid-body", "The request could not be read");
    res.status(status).type("application/problem+json").json(p.toProblem(correlation));
    return;
  }
  recordServerError();
  console.error(JSON.stringify({ level: "error", msg: "unhandled", correlationId: correlation, traceId: currentTraceId() ?? undefined, error: error instanceof Error ? error.stack : String(error) }));
  res.status(500).type("application/problem+json").json({ type: "about:blank", title: "Internal error", status: 500, correlationId: correlation });
}
