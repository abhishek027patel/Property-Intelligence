import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { CircuitBreaker, CircuitOpenError, guardedFetch } from "../src/platform/circuit-breaker.ts";
import { EventBus, HandlerError, newEvent, NoopPublisher } from "../src/platform/events.ts";
import type { Notification } from "../src/platform/integrations.ts";
import { createLlmProvider } from "../src/platform/llm-providers.ts";
import { ClamAvScanner } from "../src/platform/malware.ts";
import { canSendLater, EmailNotifier, MultiNotifier, notSent, WhatsAppCloudNotifier } from "../src/platform/notifiers.ts";
import { ExpoPushSender } from "../src/platform/push.ts";
import { S3Storage } from "../src/platform/s3-storage.ts";
import { registerNotifications } from "../src/modules/notifications/notifications-module.ts";
import { MemoryOutbox, MemoryStore } from "../src/platform/store.ts";
import type { OpsJob } from "../src/domain/operations.ts";

/** A service whose answer the test chooses, and a clock it moves. */
function service(name = "Test", answer: number | "silent" = 500) {
  const s = { answer: answer as number | "silent", calls: 0, now: 1_000_000 };
  const breaker = new CircuitBreaker(name, { now: () => s.now });
  const http = guardedFetch(breaker, async () => {
    s.calls++;
    if (s.answer === "silent") throw new TypeError("fetch failed");
    return new Response("{}", { status: s.answer });
  });
  return { s, breaker, http };
}
const quietly = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as Error & { code?: string; status?: number });

test("five failures pause the service; then nobody waits for it", async () => {
  const { s, breaker, http } = service();
  for (let i = 0; i < 5; i++) assert.equal((await http("https://x.test")).status, 500);
  assert.equal(breaker.state, "open");
  assert.ok(await quietly(http("https://x.test")) instanceof CircuitOpenError);
  assert.equal(s.calls, 5, "not called while paused");
  assert.equal(breaker.pausedUntil, new Date(s.now + 30_000).toISOString());
});

test("after the pause one call tries it: a failure pauses again, a success opens the way", async () => {
  const { s, breaker, http } = service("Test", "silent");
  for (let i = 0; i < 5; i++) await quietly(http("https://x.test"));
  s.now += 30_000;
  const both = await Promise.all([quietly(http("https://x.test")), quietly(http("https://x.test"))]);
  assert.equal(s.calls, 6, "only one of two calls goes through");
  assert.ok(both.some((e) => e instanceof CircuitOpenError));
  assert.equal(breaker.state, "open");
  s.now += 30_000; s.answer = 200;
  assert.equal((await http("https://x.test")).status, 200);
  assert.equal(breaker.state, "closed");
  assert.equal(breaker.pausedUntil, null);
});

test("refusals, old failures and a few among many good answers do not pause it", async () => {
  const refused = service("Test", 401);
  for (let i = 0; i < 12; i++) await refused.http("https://x.test");
  assert.equal(refused.breaker.state, "closed", "a wrong key or a missing file is an answer");
  const slow = service();
  for (let i = 0; i < 12; i++) { await slow.http("https://x.test"); slow.s.now += 20_000; }
  assert.equal(slow.breaker.state, "closed", "never five in one minute");
  const mostly = service("Test", 200);
  for (let i = 0; i < 40; i++) { mostly.s.answer = i % 3 === 0 ? 500 : 200; await mostly.http("https://x.test"); }
  assert.equal(mostly.breaker.state, "closed", "a third fails, the rest works");
});

test("a slow call from before the pause does not end it", async () => {
  const { breaker, http } = service();
  let finish: (v: string) => void = () => undefined;
  const slow = breaker.run(() => new Promise<string>((r) => { finish = r; }));
  for (let i = 0; i < 5; i++) await http("https://x.test");
  finish("late");
  assert.equal(await slow, "late");
  assert.equal(breaker.state, "open");
});

test("AI and file storage say so at once while paused", async () => {
  const ai = service("AI model", "silent"), files = service("File storage", "silent");
  const llm = createLlmProvider("openai", { model: "m", apiKey: "k", fetch: ai.http });
  const ask = () => quietly(llm.complete({ feature: "t", promptVersion: "1", messages: [], maxOutputTokens: 1 }));
  for (let i = 0; i < 5; i++) assert.equal((await ask())?.code, "ai-provider-unreachable");
  assert.deepEqual([(await ask())?.code, ai.s.calls], ["ai-provider-paused", 5]);
  const storage = new S3Storage({ bucket: "b", region: "r", accessKeyId: "a", secretAccessKey: "s", fetch: files.http });
  for (let i = 0; i < 6; i++) assert.equal((await quietly(storage.read("a/b")))?.code, "storage-unreachable");
  assert.equal(files.s.calls, 5);
  assert.ok((await storage.createUploadSlot("a/b", "image/jpeg", 1)).uploadUrl, "upload links need no call, so they still work");
});

test("a paused virus check never calls a file clean, and a file it refuses does not pause it", async () => {
  const breaker = new CircuitBreaker("Virus check");
  const server = createServer((c) => { c.on("error", () => undefined); c.once("data", () => c.end("INSTREAM size limit exceeded. ERROR\0")); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const scanner = new ClamAvScanner({ host: "127.0.0.1", port, timeoutMs: 2_000 }, breaker);
  for (let i = 0; i < 7; i++) assert.equal((await quietly(scanner.scan(new Uint8Array(4))))?.code, "scan-unavailable");
  assert.equal(breaker.state, "closed");
  await new Promise((r) => server.close(r));
  for (let i = 0; i < 12 && breaker.state === "closed"; i++) await quietly(scanner.scan(new Uint8Array(4)));
  assert.equal(breaker.state, "open");
  assert.equal((await quietly(scanner.scan(new Uint8Array(4))))?.code, "scan-unavailable");
});

const job: OpsJob = {
  id: "JOB-7", propertyId: "PI-IND-2026-000007", propertyTitle: "2 BHK Apartment", city: "Indore", customerName: "Asha Verma", product: "Inspection + Report",
  priceInr: 14900, payment: "PAID", status: "SCHEDULED", requestedAt: "2026-12-01T10:00:00Z", scheduledAt: "2026-12-03T04:30:00Z", inspectorId: "INS-01",
  customerNotes: "", internalNotes: "", qa: [], audit: [], customerEmail: "asha@example.test", customerPhone: "+919876543210", whatsappOptIn: true,
};

test("only a message that has certainly not gone out is sent later", async () => {
  const message: Notification = { channel: "email", to: "a@example.test", template: "t", subject: "s", text: "t", whatsappTemplate: "w", whatsappParams: [], jobId: "JOB-7" };
  const later = async (answer: number | "silent") => canSendLater(await quietly(new EmailNotifier("resend", { apiKey: "k", from: "f", fetch: service("Email", answer).http }).send(message)));
  assert.deepEqual([await later(429), await later(503), await later(500), await later("silent"), await later(400)], [true, true, false, false, false]);
  const { http } = service("Email");
  const multi = new MultiNotifier([new EmailNotifier("resend", { apiKey: "k", from: "f", fetch: http })]);
  for (let i = 0; i < 5; i++) assert.equal(await quietly(multi.send(message)), null, "may have gone out: logged, not repeated");
  assert.ok(canSendLater(await quietly(multi.send(message))), "paused: not called, so later is safe");
  const push = service("Phone notifications", 503);
  assert.ok(canSendLater(await quietly(new ExpoPushSender({ accessToken: null, fetch: push.http }).send([{ to: "x", title: "t", body: "b", data: {} }]))));
});

test("WhatsApp waits and is sent later; the e-mail that went out is not sent again", async () => {
  const jobs = new MemoryStore<OpsJob>(new MemoryOutbox());
  await jobs.save(job.id, job, 0);
  const sent: string[] = [];
  let whatsappUp = false;
  const bus = new EventBus(new NoopPublisher());
  registerNotifications(bus, { async send(n) { if (n.channel === "whatsapp" && !whatsappUp) throw notSent("WhatsApp"); sent.push(n.channel); } }, { jobs, customerAppUrl: "https://pi.test" });
  const event = newEvent("InspectionScheduled", "test", job.id, {});
  const failed = await quietly(bus.dispatch(event));
  assert.ok(failed instanceof HandlerError);
  whatsappUp = true;
  await bus.dispatch(event, failed.handled);
  assert.deepEqual(sent, ["email", "whatsapp"]);
  await jobs.save(job.id, { ...job, status: "CANCELLED" }, 1);
  await bus.dispatch(newEvent("InspectionScheduled", "test", job.id, {}));
  assert.equal(sent.length, 2, "a booking cancelled meanwhile is not announced");
});

test("WhatsApp provider passes on that it is paused", async () => {
  const { http } = service("WhatsApp", 429);
  const wa = new WhatsAppCloudNotifier({ token: "t", phoneNumberId: "1", fetch: http });
  const n: Notification = { channel: "whatsapp", to: "+91 1", template: "t", subject: "", text: "", whatsappTemplate: "w", whatsappParams: [], jobId: "J" };
  assert.ok(canSendLater(await quietly(wa.send(n))));
});
