/**
 * Request limits (SSOT 57): a general limit per client address before sign-in and per account after it, and
 * stricter limits where a request costs money, sends something, or could be used to guess (coupon codes).
 * The table is rate-limits.json, shared with the gateway (generated into RateLimits.cs).
 */
import table from "./rate-limits.json" with { type: "json" };

export type RateLimitRule = {
  name: string;
  description: string;
  methods: string[];
  /** Anchored regular expression on the request path. */
  path: string;
  /** Only when this query parameter is present and not empty. */
  whenQuery?: string;
  per: "user" | "ip";
  limit: number;
  windowSeconds: number;
};

export type Limit = { limit: number; windowSeconds: number };

export const GENERAL_LIMITS = table.general as { perIp: Limit; perUser: Limit };
export const RATE_LIMIT_RULES = table.rules as RateLimitRule[];

const compiled = RATE_LIMIT_RULES.map((r) => ({ rule: r, path: new RegExp(r.path) }));

/** The rules a request falls under (it must pass every one). */
export function rulesFor(method: string, path: string, query: Record<string, unknown>, per: "user" | "ip"): RateLimitRule[] {
  return compiled
    .filter(({ rule, path: re }) => rule.per === per && rule.methods.includes(method) && re.test(path)
      && (!rule.whenQuery || (typeof query[rule.whenQuery] === "string" && (query[rule.whenQuery] as string).trim() !== "")))
    .map(({ rule }) => rule);
}

/** Fixed-window counters in memory (per running copy of the service). */
export class FixedWindowCounter {
  private buckets = new Map<string, { count: number; resetAt: number }>();

  /** Counts one request; returns the seconds to wait when over the limit, or 0. */
  hit(key: string, limit: Limit, now: number): number {
    if (this.buckets.size > 50_000) this.sweep(now);
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + limit.windowSeconds * 1000 });
      return 0;
    }
    if (bucket.count >= limit.limit) return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    bucket.count += 1;
    return 0;
  }

  private sweep(now: number) {
    for (const [key, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(key);
  }
}
