/**
 * What a service needs that runs this backend's own modules (ADR-006): the caller from the gateway, the detail for the
 * gateway's audit log, the lock on /internal, and questions to the other services.
 */
import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { isRole } from "../domain/access.ts";
import type { Actor } from "../http/middleware.ts";
import { ProblemError } from "../http/problem.ts";
import { CircuitBreaker, guardedFetch } from "./circuit-breaker.ts";

/** The caller, as the gateway passes it from a verified token; this service is reachable through the gateway only. */
export function signedIn(req: Request, res: Response, next: NextFunction) {
  const id = req.header("x-actor-id")?.trim(), roles = (req.header("x-actor-role") ?? "").split(",").map((r) => r.trim()).filter(isRole);
  if (!id || !roles.length) return next(new ProblemError(401, "unauthenticated", "Sign in required"));
  res.locals.actor = { id, name: req.header("x-actor-name")?.trim() || id, email: req.header("x-actor-email") || null, roles } satisfies Actor;
  next();
}

/** Tells the gateway's audit log what a request did (auditDetail in the modules). The gateway takes the header out again. */
export function describeForAudit(_req: Request, res: Response, next: NextFunction) {
  const write = res.writeHead.bind(res) as (...args: unknown[]) => Response;
  res.writeHead = ((...args: unknown[]) => {
    const d = res.locals.audit as Record<string, unknown> | undefined;
    if (d && res.statusCode < 400) res.setHeader("x-audit-detail", Buffer.from(JSON.stringify({ before: null, after: null, ...d })).toString("base64url"));
    return write(...args);
  }) as typeof res.writeHead;
  next();
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Only for other services: no gateway passes /internal on, and INTERNAL_TOKEN is the second lock. Unset = refused. */
export const internalOnly = (token: string) => (req: Request, _res: Response, next: NextFunction) => {
  if (!token) return next(new ProblemError(503, "not-configured", "INTERNAL_TOKEN is not configured"));
  next(same(req.header("x-internal-token") ?? "", token) ? undefined : new ProblemError(403, "forbidden", "Internal calls only"));
};

export type Ask = (method: "GET" | "POST", path: string, body?: unknown) => Promise<unknown>;

export const away = () => new ProblemError(503, "service-unavailable", "This is not available right now", "Another part of the platform did not answer. Try again in a minute.");

/**
 * The other services' /internal addresses, which no gateway passes on; INTERNAL_TOKEN is the second lock. Each has its own
 * circuit breaker. "Not found" is an answer (null); anything else that is not an answer means "away".
 */
export function peers<Name extends string>(names: readonly Name[], urls: Partial<Record<Name, string>>, token: string, inner: typeof fetch = fetch): Record<Name, Ask> {
  const one = (name: Name): Ask => {
    const send = guardedFetch(new CircuitBreaker(`${name} service`), inner);
    return async (method, path, body) => {
      const base = urls[name];
      if (!base || !token) throw new ProblemError(503, "not-configured", "This is not set up yet", `SERVICE_URLS needs the ${name} service, and INTERNAL_TOKEN must be set.`);
      let res: globalThis.Response;
      try {
        res = await send(`${base}${path}`, { method, headers: { "x-internal-token": token, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(name === "ai" ? 65_000 : 10_000), redirect: "error" });
        if (res.status === 404) return null;
        if (res.ok) return await res.json();
      } catch {
        throw away();
      }
      throw away();
    };
  };
  return Object.fromEntries(names.map((n) => [n, one(n)])) as Record<Name, Ask>;
}

/** SERVICE_URLS: name=url pairs, separated by commas. */
export const serviceUrls = <Name extends string>(text: string | null) =>
  Object.fromEntries((text ?? "").split(",").filter((p) => p.includes("=")).map((p) => [p.slice(0, p.indexOf("=")).trim(), p.slice(p.indexOf("=") + 1).trim().replace(/\/+$/, "")])) as Partial<Record<Name, string>>;
