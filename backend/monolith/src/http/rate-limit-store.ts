import type { Pool } from "pg";
import type { ShortLived } from "../platform/redis.ts";
import { warnings } from "../platform/warnings.ts";
import { FixedWindowCounter, type Limit } from "../domain/rate-limits.ts";

/** One request counted against several limits at once. */
export type Hit = { key: string; limit: Limit };

export interface RateLimitStore {
  /** Counts the request against each limit; returns, per limit in the same order, the seconds to wait (0 = within it). */
  hit(hits: Hit[], now: number): Promise<number[]>;
}

/** Counters in this process: right for one copy of the API, and for tests. */
export class MemoryRateLimitStore implements RateLimitStore {
  private counter = new FixedWindowCounter();
  async hit(hits: Hit[], now: number) {
    return hits.map((h) => this.counter.hit(h.key, h.limit, now));
  }
}

/**
 * Counters shared by every copy of the API. Fixed windows aligned to the clock; one round trip per request for all its
 * limits. If the counters cannot be reached the request is checked against this copy's own instead (never against none),
 * and the problem is logged once a minute at most.
 */
abstract class SharedRateLimitStore implements RateLimitStore {
  private fallback = new MemoryRateLimitStore();
  private warn = warnings("shared request limits unavailable; using this copy's counters");

  /** Counts the request in each window and returns the new counts, in order. */
  protected abstract count(keys: string[], starts: number[], windows: number[], now: number): Promise<number[]>;

  async hit(hits: Hit[], now: number) {
    if (hits.length === 0) return [];
    const windows = hits.map((h) => h.limit.windowSeconds * 1000);
    const starts = windows.map((w) => Math.floor(now / w) * w);
    try {
      const counts = await this.count(hits.map((h) => h.key), starts, windows, now);
      return hits.map((h, i) => (counts[i]! > h.limit.limit ? Math.max(1, Math.ceil((starts[i]! + windows[i]! - now) / 1000)) : 0));
    } catch (error) {
      this.warn(error);
      return this.fallback.hit(hits, now);
    }
  }
}

/** In Redis (ADR-007): a counter per window that ends by itself, so there is nothing to clean up. */
export class RedisRateLimitStore extends SharedRateLimitStore {
  private redis: Pick<ShortLived, "count">;
  constructor(redis: Pick<ShortLived, "count">) {
    super();
    this.redis = redis;
  }
  protected count(keys: string[], starts: number[], windows: number[]) {
    return this.redis.count(keys.map((k, i) => `pi:limit:${k}:${starts[i]}`), windows);
  }
}

/** In PostgreSQL (migration 009: an unlogged table, so counting does not write the transaction log). */
export class PostgresRateLimitStore extends SharedRateLimitStore {
  private lastSweep = 0;
  private pool: Pool;

  constructor(pool: Pool) {
    super();
    this.pool = pool;
  }

  protected async count(keys: string[], starts: number[], _windows: number[], now: number) {
    const { rows } = await this.pool.query<{ i: number; count: number }>(
      `insert into platform.rate_limits (key, window_start, count)
       select key, window_start, 1 from unnest($1::text[], $2::bigint[]) as h(key, window_start)
       on conflict (key, window_start) do update set count = platform.rate_limits.count + 1
       returning (array_position($1::text[], key)) - 1 as i, count`,
      [keys, starts],
    );
    void this.sweep(now);
    const counts = keys.map(() => 0);
    for (const r of rows) counts[r.i] = r.count;
    return counts;
  }

  /** Old windows are deleted by whichever copy gets there first, at most every 5 minutes per copy. */
  private async sweep(now: number) {
    if (now - this.lastSweep < 300_000) return;
    this.lastSweep = now;
    await this.pool.query("delete from platform.rate_limits where window_start < $1", [now - 2 * 86_400_000]).catch(() => undefined);
  }
}
