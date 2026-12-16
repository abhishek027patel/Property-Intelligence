import { createApp, memoryStores, postgresStores, seedSampleData, type Stores } from "./app.ts";
import { loadConfig } from "./config.ts";
import { openDatabases } from "./platform/databases.ts";
import { MemoryRateLimitStore, PostgresRateLimitStore, type RateLimitStore } from "./http/rate-limit-store.ts";
import { createIntegrations } from "./platform/integrations.ts";

const config = loadConfig();
let stores: Stores;
let closeDb = async () => {};
let rateLimitStore: RateLimitStore = new MemoryRateLimitStore();

if (config.storage === "postgres" && config.databases) {
  const databases = openDatabases(config.databases, config.database);
  const applied = await databases.migrate();
  if (applied.length) console.log(JSON.stringify({ level: "info", msg: "migrations applied", applied }));
  console.log(JSON.stringify({ level: "info", msg: "databases", separate: databases.separate.length, areas: databases.separate }));
  stores = postgresStores(databases);
  if (config.rateLimits?.store === "postgres") rateLimitStore = new PostgresRateLimitStore(databases.pool("platform"));
  closeDb = () => databases.close();
} else {
  stores = memoryStores();
  console.log(JSON.stringify({ level: "warn", msg: "STORAGE=memory: data is lost on restart" }));
}

if (config.seedSampleData) await seedSampleData(stores);

const { app, relay } = createApp(config, stores, createIntegrations(config), { rateLimitStore });
relay.start();
const server = app.listen(config.port, () => {
  console.log(JSON.stringify({ level: "info", msg: "listening", port: config.port, storage: config.storage }));
});

async function shutdown(signal: string) {
  console.log(JSON.stringify({ level: "info", msg: "shutting down", signal }));
  relay.stop();
  server.close(async () => {
    await relay.drain();
    await closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
