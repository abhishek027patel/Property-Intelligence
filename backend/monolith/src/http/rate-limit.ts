import type { NextFunction, Request, Response } from "express";
import { GENERAL_LIMITS, rulesFor } from "../domain/rate-limits.ts";
import { MemoryRateLimitStore, type Hit, type RateLimitStore } from "./rate-limit-store.ts";
import type { Actor } from "./middleware.ts";
import { ProblemError } from "./problem.ts";

function wait(seconds: number): string {
  if (seconds < 90) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  if (seconds < 5400) return `${Math.ceil(seconds / 60)} minutes`;
  return `${Math.ceil(seconds / 3600)} hours`;
}

/**
 * Request limits (packages/domain/src/rate-limits.json): per client address before sign-in, per account after it.
 * Over a limit: 429 with Retry-After. Counters are shared by every copy of the API when the store is PostgreSQL
 * (RATE_LIMIT_STORE, default with STORAGE=postgres), otherwise kept in this copy.
 */
export function rateLimits(enabled: boolean, store: RateLimitStore = new MemoryRateLimitStore()) {
  /** All of a request's limits in one round trip; the message names the first limit reached (the general one first). */
  const check = async (res: Response, hits: (Hit & { what: string })[]) => {
    const waits = await store.hit(hits, Date.now());
    const first = waits.findIndex((s) => s > 0);
    if (first < 0) return;
    const seconds = Math.max(...waits);
    res.setHeader("retry-after", String(seconds));
    throw new ProblemError(429, "rate-limited", "Too many requests", `${hits[first]!.what}: too many in a short time. Try again in ${wait(seconds)}.`);
  };

  /** Before sign-in: by client address (the real one, through trusted proxies only). Webhooks and health checks are not limited. */
  const byIp = async (req: Request, res: Response, next: NextFunction) => {
    if (!enabled || !req.path.startsWith("/v1/") || req.path.startsWith("/v1/payments/webhooks/")) return next();
    const ip = req.ip ?? "unknown";
    await check(res, [
      { key: `ip:${ip}`, limit: GENERAL_LIMITS.perIp, what: "Requests" },
      ...rulesFor(req.method, req.path, req.query as Record<string, unknown>, "ip").map((rule) => ({ key: `${rule.name}:ip:${ip}`, limit: rule, what: rule.description })),
    ]);
    next();
  };

  /** After sign-in: by account, so people behind one address (an office, a mobile network) do not share a limit. */
  const byUser = async (req: Request, res: Response, next: NextFunction) => {
    const actor = res.locals.actor as Actor | undefined;
    if (!enabled || !actor || !req.path.startsWith("/v1/")) return next();
    await check(res, [
      { key: `user:${actor.id}`, limit: GENERAL_LIMITS.perUser, what: "Requests" },
      ...rulesFor(req.method, req.path, req.query as Record<string, unknown>, "user").map((rule) => ({ key: `${rule.name}:user:${actor.id}`, limit: rule, what: rule.description })),
    ]);
    next();
  };

  return { byIp, byUser };
}

/** Express "trust proxy": whose X-Forwarded-For to believe. "none" turns it off. */
export function trustProxy(value: string): string | false {
  return value.trim() === "none" ? false : value;
}
