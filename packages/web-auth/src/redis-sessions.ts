import { createClient } from "@redis/client";
import type { SessionStore } from "./session-store.ts";

const START_MS = 2000, ANSWER_MS = 1000;

/** Deletes a lock only while it is still ours: another copy may have taken it after ours ran out. */
const UNLOCK = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) end return 0';

/**
 * Sessions in Redis (or anything that speaks its language: Valkey, a cloud's managed service). Runs on the app's server
 * only. It connects at the first sign-in, keeps trying when Redis is away, and answers within a second or fails.
 */
export function redisSessions(url: string): SessionStore & { close(): Promise<void> } {
  const client = createClient({ url, disableOfflineQueue: true, commandOptions: { timeout: ANSWER_MS, rejectInFlight: true }, socket: { connectTimeout: START_MS } });
  let warned = 0, started: Promise<unknown> | null = null;
  client.on("error", (error: unknown) => {
    if (Date.now() - warned < 60_000) return;
    warned = Date.now();
    console.error(JSON.stringify({ level: "error", msg: "session store not reachable", error: error instanceof Error ? error.message : String(error) }));
  });
  const ready = async () => {
    // Resolves when it is connected; while it is not, the client goes on trying and this call stops waiting.
    started ??= Promise.race([client.connect(), new Promise((done) => setTimeout(done, START_MS))]);
    await started;
    return client;
  };
  return {
    get: async (key) => (await ready()).get(key),
    set: async (key, value, ttlMs) => { await (await ready()).set(key, value, { expiration: { type: "PX", value: ttlMs } }); },
    replace: async (key, value, ttlMs) => (await (await ready()).set(key, value, { expiration: { type: "PX", value: ttlMs }, condition: "XX" })) !== null,
    delete: async (key) => { await (await ready()).del(key); },
    lock: async (key, holder, ttlMs) => (await (await ready()).set(key, holder, { expiration: { type: "PX", value: ttlMs }, condition: "NX" })) !== null,
    unlock: async (key, holder) => { await (await ready()).eval(UNLOCK, { keys: [key], arguments: [holder] }); },
    close: async () => { if (started) client.destroy(); },
  };
}
