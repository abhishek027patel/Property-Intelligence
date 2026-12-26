import { createClient } from "@redis/client";
import { CircuitBreaker } from "./circuit-breaker.ts";
import { warnings } from "./warnings.ts";

/** What the API uses Redis for (ADR-007): short-lived things that can be lost. Records stay in PostgreSQL. */
export interface ShortLived {
  /** Adds one to each counter; a new one ends by itself after its time. Returns the counts, in order. */
  count(keys: string[], ttlsMs: number[]): Promise<number[]>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
}

const START_MS = 2000, ANSWER_MS = 500;

/**
 * Redis, or anything that speaks its language (Valkey, a cloud's managed service). Every caller works without it, so a
 * slow or absent Redis must not hold a request up: half a second at most, and after a few failures not asked for a while.
 */
export function connectRedis(url: string): ShortLived & { ready: Promise<unknown>; close(): Promise<void> } {
  const client = createClient({ url, disableOfflineQueue: true, commandOptions: { timeout: ANSWER_MS, rejectInFlight: true }, socket: { connectTimeout: START_MS } });
  const breaker = new CircuitBreaker("Redis", { pauseMs: 10_000 }), warn = warnings("Redis is not reachable; the API works on without it");
  client.on("error", warn);
  const connected = client.connect().catch(warn);
  return {
    // The client goes on trying by itself; the API does not wait longer than this to start.
    ready: Promise.race([connected, new Promise((done) => setTimeout(done, START_MS).unref())]),
    count: (keys, ttlsMs) => breaker.run(async () => {
      const pipeline = client.multi();
      keys.forEach((key, i) => pipeline.incr(key).pExpire(key, ttlsMs[i]!));
      const replies = (await pipeline.execAsPipeline()) as unknown[];
      return keys.map((_, i) => Number(replies[i * 2]));
    }),
    get: (key) => breaker.run(() => client.get(key)),
    set: (key, value, ttlMs) => breaker.run(async () => { await client.set(key, value, { expiration: { type: "PX", value: ttlMs } }); }),
    delete: (key) => breaker.run(async () => { await client.del(key); }),
    close: async () => client.destroy(),
  };
}
