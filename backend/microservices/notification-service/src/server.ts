import { createServer } from "node:http";
import { Kafka, logLevel } from "kafkajs";
import { Pool } from "pg";
import { MemoryDevices, PgDevices, type DeviceStore } from "./device-store.ts";
import { Router } from "./http.ts";
import { mobileConfig, mobileRoutes } from "./mobile.ts";
import { LogSender, SeenEvents, notificationsFor, parseEnvelope } from "./notifications.ts";

const port = Number(process.env.PORT ?? 8086);
const brokers = process.env.KAFKA_BROKERS?.split(",").filter(Boolean) ?? [];
const topics = (process.env.KAFKA_TOPICS ?? "property.events,inspection.events").split(",");
const sender = new LogSender();
const seen = new SeenEvents();
let consuming = false;

async function openDevices(): Promise<DeviceStore> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log(JSON.stringify({ level: "warn", msg: "DATABASE_URL not set; devices are kept in memory only" }));
    return new MemoryDevices();
  }
  const pool = new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 5), connectionTimeoutMillis: 5000 });
  pool.on("error", (error) => console.error(JSON.stringify({ level: "error", msg: "database connection lost", error: error.name })));
  const store = new PgDevices(pool);
  await store.prepare();
  return store;
}

const router = new Router(process.env.INTERNAL_TOKEN ?? "");
router.route("GET", "/healthz", "public", () => ({ status: 200, body: { status: "ok", kafka: brokers.length ? (consuming ? "consuming" : "connecting") : "not-configured" } }));
mobileRoutes(router, await openDevices(), mobileConfig(process.env));
createServer(router.listener).listen(port, () => console.log(JSON.stringify({ level: "info", msg: "listening", port })));

if (brokers.length === 0) {
  console.log(JSON.stringify({ level: "warn", msg: "KAFKA_BROKERS not set; not consuming events" }));
} else {
  const kafka = new Kafka({ clientId: "notification-service", brokers, logLevel: logLevel.WARN });
  const consumer = kafka.consumer({ groupId: "notification-service" });
  await consumer.connect();
  for (const topic of topics) await consumer.subscribe({ topic, fromBeginning: false });
  await consumer.run({
    eachMessage: async ({ message }) => {
      const event = parseEnvelope(message.value?.toString());
      if (!event || !seen.firstTime(event.eventId)) return;
      for (const notification of notificationsFor(event)) await sender.send(notification);
    },
  });
  consuming = true;
  const stop = async () => {
    await consumer.disconnect();
    process.exit(0);
  };
  process.on("SIGTERM", () => void stop());
  process.on("SIGINT", () => void stop());
}
