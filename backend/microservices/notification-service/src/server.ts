import { createServer } from "node:http";
import { Kafka, logLevel } from "kafkajs";
import { LogSender, SeenEvents, notificationsFor, parseEnvelope } from "./notifications.ts";

const port = Number(process.env.PORT ?? 8086);
const brokers = process.env.KAFKA_BROKERS?.split(",").filter(Boolean) ?? [];
const topics = (process.env.KAFKA_TOPICS ?? "property.events,inspection.events").split(",");
const sender = new LogSender();
const seen = new SeenEvents();
let consuming = false;

createServer((req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "ok", kafka: brokers.length ? (consuming ? "consuming" : "connecting") : "not-configured" }));
    return;
  }
  res.writeHead(404).end();
}).listen(port, () => console.log(JSON.stringify({ level: "info", msg: "listening", port })));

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
