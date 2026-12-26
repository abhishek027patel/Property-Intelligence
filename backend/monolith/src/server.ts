import { createApp, ensureChecklist, memoryStores, postgresStores, seedSampleData, type Stores } from "./app.ts";
import { loadConfig } from "./config.ts";
import { DATABASE_AREAS, isUnreachable, openDatabases, type DatabaseArea } from "./platform/databases.ts";
import { PostgresIdempotencyStore, type IdempotencyStore } from "./http/idempotency.ts";
import { MemoryRateLimitStore, PostgresRateLimitStore, RedisRateLimitStore, type RateLimitStore } from "./http/rate-limit-store.ts";
import { SharedCache } from "./platform/cache.ts";
import { connectRedis } from "./platform/redis.ts";
import { createIntegrations } from "./platform/integrations.ts";
import { startUploadCleanup } from "./platform/upload-cleanup.ts";

const config = loadConfig();
let stores: Stores;
let closeDb = async () => {};
let idempotencyStore: IdempotencyStore | undefined;
let rateLimitStore: RateLimitStore = new MemoryRateLimitStore();
/** The daily AI allowance is money, so it is counted in the database, also with Redis: a restart must not reset it. */
let allowanceStore: RateLimitStore | undefined;
const redis = config.redisUrl ? connectRedis(config.redisUrl) : null;
await redis?.ready;

if (config.storage === "postgres" && config.databases) {
  const databases = openDatabases(config.databases, config.database);
  const log = (applied: string[]) => applied.length && console.log(JSON.stringify({ level: "info", msg: "migrations applied", applied }));
  log(await databases.migrate(["platform"])); // nothing works without it
  const waiting = new Set<DatabaseArea>(DATABASE_AREAS.filter((a) => a !== "platform"));
  /** An area whose database is away does not stop this copy from starting; its changes are applied once it is back. */
  const catchUp = async () => {
    for (const area of waiting) {
      try {
        log(await databases.migrate([area]));
        waiting.delete(area);
      } catch (error) {
        if (!isUnreachable(error)) throw error;
        console.error(JSON.stringify({ level: "error", msg: "database not reachable; its area is unavailable", area }));
      }
    }
  };
  await catchUp();
  const retry = () => {
    if (waiting.size === 0) return;
    setTimeout(() => void catchUp().then(retry, (error: unknown) => { console.error(JSON.stringify({ level: "error", msg: "migration failed", error: String(error) })); process.exit(1); }), 10_000).unref();
  };
  retry();
  console.log(JSON.stringify({ level: "info", msg: "databases", separate: databases.separate.length, areas: databases.separate }));
  stores = postgresStores(databases);
  allowanceStore = new PostgresRateLimitStore(databases.pool("platform"));
  if (config.rateLimits?.store === "postgres") rateLimitStore = allowanceStore;
  idempotencyStore = new PostgresIdempotencyStore(databases.pool("platform"));
  closeDb = () => databases.close();
} else {
  stores = memoryStores();
  console.log(JSON.stringify({ level: "warn", msg: "STORAGE=memory: data is lost on restart" }));
}

if (redis && config.rateLimits?.store === "redis") rateLimitStore = new RedisRateLimitStore(redis);
if (config.seedSampleData) await seedSampleData(stores);
// Not worth stopping for: another copy may have just added it, or that area's database is away (the next start adds it).
else await ensureChecklist(stores).catch((error: unknown) => console.warn(JSON.stringify({ level: "warn", msg: "first checklist not added", error: String(error) })));

const integrations = createIntegrations(config);
const { app, relay, accounts, retrySignIns } = createApp(config, stores, integrations, { rateLimitStore, ...(allowanceStore ? { allowanceStore } : {}), ...(redis ? { cache: new SharedCache(redis) } : {}), ...(idempotencyStore ? { idempotencyStore } : {}) });
relay.start();
const stopCleanup = startUploadCleanup({ ...stores, storage: integrations.storage });
const stopAccounts = accounts?.start();
const signInTimer = setInterval(() => void retrySignIns().catch((error: unknown) => console.error(JSON.stringify({ level: "error", msg: "sign-ins not checked; will retry", error: String(error) }))), 6 * 60 * 60 * 1000).unref();
const server = app.listen(config.port, () => {
  console.log(JSON.stringify({ level: "info", msg: "listening", port: config.port, storage: config.storage }));
});

async function shutdown(signal: string) {
  console.log(JSON.stringify({ level: "info", msg: "shutting down", signal }));
  stopCleanup();
  stopAccounts?.();
  clearInterval(signInTimer);
  const settled = relay.stop();
  server.close(async () => {
    await settled; // events still waiting are picked up by another copy, or at the next start
    await redis?.close();
    await closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
