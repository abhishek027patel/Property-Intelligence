import { createServer } from "node:http";
import { Kafka, logLevel, type Consumer } from "kafkajs";
import { notificationConfig, pushConfig } from "../../../monolith/src/config.ts";
import { CircuitBreaker, guardedFetch } from "../../../monolith/src/platform/circuit-breaker.ts";
import { createPool, migrate } from "../../../monolith/src/platform/db.ts";
import { EventBus, NoopPublisher } from "../../../monolith/src/platform/events.ts";
import { createNotifier, createPush, type Http, type Service } from "../../../monolith/src/platform/integrations.ts";
import { OutboxRelay } from "../../../monolith/src/platform/outbox-relay.ts";
import { peers, serviceUrls } from "../../../monolith/src/platform/service-kit.ts";
import { MemoryDevices, PgDevices } from "./device-store.ts";
import { Router } from "./http.ts";
import { MemoryInbox, parseEnvelope, PgInbox } from "./inbox.ts";
import { registerMessages } from "./messages.ts";
import { mobileConfig, mobileRoutes } from "./mobile.ts";

const env = (name: string) => process.env[name]?.trim() || null;
const log = (level: "info" | "warn" | "error", msg: string, more: object = {}) => console[level](JSON.stringify({ level, msg, ...more }));

const url = env("DATABASE_URL"), pool = url ? createPool(url, { poolMax: Number(env("DATABASE_POOL_MAX") ?? 5) }) : null;
if (!pool && process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is needed");
if (!pool) log("warn", "DATABASE_URL not set; devices and waiting messages are kept in memory only");
const devices = pool ? new PgDevices(pool) : new MemoryDevices();
if (devices instanceof PgDevices) await devices.prepare(); // waits for a database that is still starting
if (pool) await migrate(pool, "service", new URL("../migrations/", import.meta.url));
const inbox = pool ? new PgInbox(pool) : new MemoryInbox();

const breakers = new Map<Service, CircuitBreaker>();
const http: Http = (service) => guardedFetch(breakers.get(service) ?? breakers.set(service, new CircuitBreaker(service)).get(service)!);
const notifications = notificationConfig(), push = pushConfig();
const ask = peers(["inspection", "documents"] as const, serviceUrls(env("SERVICE_URLS")), env("INTERNAL_TOKEN") ?? "");
const address = (name: string, local: string) => (env(name) ?? local).replace(/\/$/, "");

const bus = new EventBus(new NoopPublisher());
registerMessages(bus, {
  notifier: createNotifier({ notifications }, http), push: createPush({ push }, http), devices, ...ask,
  urls: { customer: address("CUSTOMER_APP_URL", "http://localhost:3000"), partner: address("PARTNER_APP_URL", "http://localhost:3003"), studio: env("STUDIO_APP_URL")?.replace(/\/$/, "") ?? null },
});
const relay = new OutboxRelay(inbox.events, bus);
relay.start();

const brokers = env("KAFKA_BROKERS")?.split(",").filter(Boolean) ?? [];
let consuming = false;
const router = new Router(env("INTERNAL_TOKEN") ?? "");
router.route("GET", "/healthz", "public", () => ({ status: 200, body: { status: "ok", kafka: brokers.length ? (consuming ? "consuming" : "connecting") : "not-configured" } }));
/** For the integrations page (document-service asks); the same words as the monolith's. */
router.route("GET", "/internal/integrations", "internal", () => ({ status: 200, body: ([
  ["Email", notifications.email.provider, notifications.email.provider ? `From ${notifications.email.from}` : "Messages are logged, not sent"],
  ["WhatsApp", notifications.whatsapp.provider, notifications.whatsapp.provider ? "Approved templates, opt-in customers only" : "Not sent"],
  ["Phone notifications", push.provider, push.provider ? "Through Expo to Android and iPhone" : "Logged, not sent"],
] as const).map(([area, provider, detail]) => ({ area, provider: provider ?? "none", configured: Boolean(provider), detail, pausedUntil: breakers.get(area)?.pausedUntil ?? null })) }));
mobileRoutes(router, devices, mobileConfig(process.env));
const port = Number(env("PORT") ?? 8086);
const server = createServer(router.listener).listen(port, () => log("info", "listening", { port }));

let consumer: Consumer | null = null;
if (!brokers.length) log("warn", "KAFKA_BROKERS not set; not consuming events");
else {
  consumer = new Kafka({ clientId: "notification-service", brokers, logLevel: logLevel.WARN }).consumer({ groupId: "notification-service" });
  await consumer.connect();
  // From now on, not from the beginning: nobody wants a message about last month's booking.
  for (const topic of (env("KAFKA_TOPICS") ?? "inspection.events,backoffice.events").split(",")) await consumer.subscribe({ topic, fromBeginning: false });
  // Kept first, sent by the relay. If it cannot be kept, this throws and Kafka gives it again.
  await consumer.run({ eachMessage: async ({ message }) => { const event = parseEnvelope(message.value?.toString()); if (event) await inbox.keep(event); } });
  consuming = true;
}

async function stop() {
  server.close();
  await consumer?.disconnect().catch(() => undefined);
  await relay.stop();
  await pool?.end();
  process.exit(0);
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
