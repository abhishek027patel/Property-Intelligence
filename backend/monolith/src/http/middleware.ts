import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ZodError, type ZodType } from "zod";
import { ProblemError } from "./problem.ts";
import type { Config } from "../config.ts";

/** Every request gets a correlation id (SSOT 41, 100); echoed back and logged. */
export function correlationId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header("x-correlation-id");
  const id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  res.locals.correlationId = id;
  res.setHeader("x-correlation-id", id);
  next();
}

/** One JSON log line per request. Never logs bodies (they can contain personal data). */
export function requestLog(req: Request, res: Response, next: NextFunction) {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    if (process.env.NODE_ENV === "test") return;
    console.log(
      JSON.stringify({ level: "info", msg: "http", method: req.method, path: req.path, status: res.statusCode, ms: Math.round(ms), correlationId: res.locals.correlationId }),
    );
  });
  next();
}

export type Actor = { id: string; role: "customer" | "inspector" | "operations" | "qa" | "system" };

/**
 * Authentication placeholder. AUTH_MODE=dev-header trusts `X-Actor-Id` / `X-Actor-Role` headers so the
 * frontends and tests can act as different roles. Replace with OIDC/JWT validation before any real data.
 */
export function authenticate(config: Config) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (config.authMode === "disabled") {
      res.locals.actor = { id: "anonymous", role: "operations" } satisfies Actor;
      return next();
    }
    const role = req.header("x-actor-role") ?? "customer";
    const allowed: Actor["role"][] = ["customer", "inspector", "operations", "qa", "system"];
    if (!allowed.includes(role as Actor["role"])) return next(new ProblemError(401, "unauthenticated", "Unknown role"));
    res.locals.actor = { id: req.header("x-actor-id") ?? `dev-${role}`, role } as Actor;
    next();
  };
}

export function requireRole(...roles: Actor["role"][]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const actor = res.locals.actor as Actor | undefined;
    if (!actor || !roles.includes(actor.role)) return next(new ProblemError(403, "forbidden", "Not allowed for this role"));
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
        error.issues.map((i) => ({ field: i.path.join("."), code: i.code, message: i.message })),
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
  console.error(JSON.stringify({ level: "error", msg: "unhandled", correlationId: correlation, error: error instanceof Error ? error.stack : String(error) }));
  res.status(500).type("application/problem+json").json({ type: "about:blank", title: "Internal error", status: 500, correlationId: correlation });
}
