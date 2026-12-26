import type { Server } from "node:http";
import { Kafka, logLevel, type Consumer, type Producer } from "kafkajs";
import type { Pool } from "pg";
import { malwareConfig, objectStorageConfig, studioConfig } from "../../../monolith/src/config.ts";
import { MemoryRateLimitStore, PostgresRateLimitStore } from "../../../monolith/src/http/rate-limit-store.ts";
import { DESIGN_CHANGE_PROMPT_VERSION } from "../../../monolith/src/modules/design/design-assistant.ts";
import { CircuitBreaker, guardedFetch } from "../../../monolith/src/platform/circuit-breaker.ts";
import { createPool, migrate } from "../../../monolith/src/platform/db.ts";
import { EventBus, type DomainEvent } from "../../../monolith/src/platform/events.ts";
import { createScanner, createStorage } from "../../../monolith/src/platform/integrations.ts";
import { OutboxRelay } from "../../../monolith/src/platform/outbox-relay.ts";
import { MemoryOutbox, MemoryStore, PgOutbox, PgStore, type Outbox } from "../../../monolith/src/platform/store.ts";
import { createApp, followMerge, type Stores } from "./app.ts";
import { openQuotes, peers, propertySource, RemoteDesignAi, rateSource, reportSource, type PeerName } from "./peers.ts";

const env = (name: string) => process.env[name]?.trim() || null;
const log = (level: "info" | "warn" | "error", msg: string, more: object = {}) => console[level](JSON.stringify({ level, msg, ...more }));

/** The Studio's records and the catalogue's may be in two databases (DATABASE_URL_CATALOG), as in the monolith (ADR-005). */
async function openStores(): Promise<{ stores: Stores; outboxes: Outbox[]; pools: Pool[] }> {
  const design = env("DATABASE_URL_DESIGN") ?? env("DATABASE_URL"), catalog = env("DATABASE_URL_CATALOG") ?? design;
  if (!design || !catalog) {
    if (process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is needed");
    log("warn", "DATABASE_URL not set; designs are kept in memory only");
    const outbox = new MemoryOutbox();
    return { outboxes: [outbox], pools: [], stores: { designs: new MemoryStore(outbox), versions: new MemoryStore(outbox), images: new MemoryStore(outbox), renders: new MemoryStore(outbox), products: new MemoryStore(outbox) } };
  }
  const options = { poolMax: Number(env("DB_POOL_MAX") ?? 5) }, designs = createPool(design, options), products = catalog === design ? designs : createPool(catalog, options), pools = [...new Set([designs, products])];
  await migrate(designs, "design");
  await migrate(products, "catalog");
  await migrate(designs, "service", new URL("../migrations/", import.meta.url));
  return {
    pools, outboxes: pools.map((p) => new PgOutbox(p)),
    stores: { designs: new PgStore(designs, "design.designs"), versions: new PgStore(designs, "design.versions"), images: new PgStore(designs, "design.images"), renders: new PgStore(designs, "design.renders"), products: new PgStore(products, "catalog.products") },
  };
}

const { stores, outboxes, pools } = await openStores();
const urls = Object.fromEntries((env("SERVICE_URLS") ?? "").split(",").filter((p) => p.includes("=")).map((p) => [p.slice(0, p.indexOf("=")).trim(), p.slice(p.indexOf("=") + 1).trim().replace(/\/+$/, "")])) as Partial<Record<PeerName, string>>;
const internalToken = env("INTERNAL_TOKEN") ?? "", ask = peers(urls, internalToken), ai = new RemoteDesignAi(ask.ai, DESIGN_CHANGE_PROMPT_VERSION);
const studio = studioConfig();

const app = createApp({
  studio, internalToken, stores, ai,
  customerAppUrl: env("CUSTOMER_APP_URL") ?? "http://localhost:3000",
  storage: createStorage({ objectStorage: objectStorageConfig() }, (service) => guardedFetch(new CircuitBreaker(service))),
  scanner: createScanner(malwareConfig(), new CircuitBreaker("Virus check")),
  counter: pools[0] ? new PostgresRateLimitStore(pools[0]) : new MemoryRateLimitStore(),
  properties: propertySource(ask.property), report: reportSource(ask.property, ask.inspection), rates: rateSource(ask.documents), openQuotes: openQuotes(ask.documents),
});
const port = Number(env("PORT") ?? 8087);
const server: Server = app.listen(port, () => log("info", "listening", { port, studio: studio.enabled ? "open" : "closed" }));

// Never in the way of a request: until ai-service has answered, the chat works by its rules.
void ai.refresh();
const aiTimer = setInterval(() => void ai.refresh(), 60_000);
aiTimer.unref();

const brokers = env("KAFKA_BROKERS")?.split(",").filter(Boolean) ?? [];
let relay: OutboxRelay | null = null, consumer: Consumer | null = null, producer: Producer | null = null;
if (!brokers.length) log("warn", "KAFKA_BROKERS not set; events wait in the outbox and merges are not followed");
else {
  const kafka = new Kafka({ clientId: "design-service", brokers, logLevel: logLevel.WARN }), topic = env("KAFKA_TOPIC") ?? "design.events";
  const send = producer = kafka.producer({ idempotent: true, maxInFlightRequests: 1 });
  await send.connect();
  relay = new OutboxRelay(outboxes, new EventBus({ publish: async (event) => { await send.send({ topic, messages: [{ key: event.aggregateId, value: JSON.stringify(event) }] }); } }));
  relay.start();
  consumer = kafka.consumer({ groupId: "design-service" });
  await consumer.connect();
  await consumer.subscribe({ topic: "property.events", fromBeginning: true });
  // A failure is thrown on purpose: the message is given again. Following a merge twice changes nothing.
  await consumer.run({ eachMessage: async ({ message }) => { const event = envelope(message.value?.toString()); if (event) await followMerge(stores, event); } });
}

function envelope(text: string | undefined): DomainEvent | null {
  try {
    const e = JSON.parse(text ?? "null") as DomainEvent | null;
    return e && typeof e.eventType === "string" && e.payload && typeof e.payload === "object" ? e : null;
  } catch {
    return null; // not one of ours; asking for it again would stop everything behind it
  }
}

async function stop() {
  clearInterval(aiTimer);
  server.close();
  await consumer?.disconnect().catch(() => undefined);
  await relay?.stop();
  await producer?.disconnect().catch(() => undefined);
  await Promise.all(pools.map((p) => p.end()));
  process.exit(0);
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
