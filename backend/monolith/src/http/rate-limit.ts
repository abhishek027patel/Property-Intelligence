import type { NextFunction, Request, Response } from "express";
import { FixedWindowCounter, GENERAL_LIMITS, rulesFor, type Limit } from "../domain/rate-limits.ts";
import type { Actor } from "./middleware.ts";
import { ProblemError } from "./problem.ts";

function wait(seconds: number): string {
  if (seconds < 90) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  if (seconds < 5400) return `${Math.ceil(seconds / 60)} minutes`;
  return `${Math.ceil(seconds / 3600)} hours`;
}

/**
 * Request limits (packages/domain/src/rate-limits.json): per client address before sign-in, per account after it.
 * Over a limit: 429 with Retry-After. Counters are in memory, per running copy of the API.
 */
export function rateLimits(enabled: boolean) {
  const counter = new FixedWindowCounter();

  const check = (res: Response, key: string, limit: Limit, what: string) => {
    const seconds = counter.hit(key, limit, Date.now());
    if (seconds === 0) return;
    res.setHeader("retry-after", String(seconds));
    throw new ProblemError(429, "rate-limited", "Too many requests", `${what}: too many in a short time. Try again in ${wait(seconds)}.`);
  };

  /** Before sign-in: by client address (the real one, through trusted proxies only). Webhooks and health checks are not limited. */
  const byIp = (req: Request, res: Response, next: NextFunction) => {
    if (!enabled || !req.path.startsWith("/v1/") || req.path.startsWith("/v1/payments/webhooks/")) return next();
    const ip = req.ip ?? "unknown";
    check(res, `ip:${ip}`, GENERAL_LIMITS.perIp, "Requests");
    for (const rule of rulesFor(req.method, req.path, req.query as Record<string, unknown>, "ip")) check(res, `${rule.name}:ip:${ip}`, rule, rule.description);
    next();
  };

  /** After sign-in: by account, so people behind one address (an office, a mobile network) do not share a limit. */
  const byUser = (req: Request, res: Response, next: NextFunction) => {
    const actor = res.locals.actor as Actor | undefined;
    if (!enabled || !actor || !req.path.startsWith("/v1/")) return next();
    check(res, `user:${actor.id}`, GENERAL_LIMITS.perUser, "Requests");
    for (const rule of rulesFor(req.method, req.path, req.query as Record<string, unknown>, "user")) check(res, `${rule.name}:user:${actor.id}`, rule, rule.description);
    next();
  };

  return { byIp, byUser };
}

/** Express "trust proxy": whose X-Forwarded-For to believe. "none" turns it off. */
export function trustProxy(value: string): string | false {
  return value.trim() === "none" ? false : value;
}
