import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Pool } from "pg";
import { EventBus, newEvent, NoopPublisher } from "../../../monolith/src/platform/events.ts";
import type { Notification } from "../../../monolith/src/platform/integrations.ts";
import { notSent } from "../../../monolith/src/platform/notifiers.ts";
import { migrate } from "../../../monolith/src/platform/db.ts";
import { OutboxRelay } from "../../../monolith/src/platform/outbox-relay.ts";
import type { PushMessage } from "../../../monolith/src/platform/push.ts";
import { away, type Ask } from "../../../monolith/src/platform/service-kit.ts";
import { MemoryDevices } from "../src/device-store.ts";
import { MemoryInbox, parseEnvelope, PgInbox, type Inbox } from "../src/inbox.ts";
import { registerMessages } from "../src/messages.ts";

const JOB = { id: "JOB-1", propertyId: "PI-1", propertyTitle: "2 BHK", city: "Indore", customerId: "asha", customerName: "Asha Verma", customerEmail: "asha@example.test", customerPhone: "+919876543210", whatsappOptIn: true, status: "SCHEDULED", scheduledAt: "2026-12-30T04:30:00Z", inspectorId: "INS-1" };
const ANSWERS: Record<string, unknown> = {
  "/internal/messages/job JOB-1": JOB, "/internal/messages/inspector INS-1": { userId: "ravi" }, "/internal/messages/customer asha": { name: "Asha Verma", email: "asha@example.test" },
  "/internal/messages/lead QR-1": { category: "Waterproofing", city: "Indore", vendors: [{ name: "Vik Rao", email: "vik@example.test" }, { name: "", email: null }, { name: "Mina", email: "mina@example.test" }] },
  "/internal/messages/quote Q-1": { title: "Bathroom wall", vendorName: "Rao Works", fromDesign: true, customerId: "asha" },
  "/internal/messages/project PRJ-1": { title: "Bathroom wall", vendor: { name: "Vik Rao", email: "vik@example.test" } },
};

async function service(inbox: Inbox = new MemoryInbox()) {
  const sent: Notification[] = [], pushed: PushMessage[] = [], state = { away: false, refuse: "" }, devices = new MemoryDevices();
  for (const [userId, app] of [["ravi", "inspector"], ["asha", "customer"]] as const) await devices.save({ id: `DEV-${userId}`, userId, app, installationId: userId, platform: "android", appVersion: "1.0.0", name: "Phone", pushToken: `token-${userId}`, status: "ACTIVE", createdAt: "", lastSeenAt: "", removedAt: null, removedBy: null }, 0);
  const ask: Ask = async (_method, path, body) => { if (state.away) throw away(); return ANSWERS[`${path} ${(body as { id: string }).id}`] ?? null; };
  const bus = new EventBus(new NoopPublisher());
  registerMessages(bus, {
    notifier: { send: async (n) => { if (n.to === state.refuse) throw notSent("Test"); sent.push(n); } },
    push: { send: async (m) => { pushed.push(...m); return m.map(({ to }) => ({ to, ok: true, unregistered: to === "token-asha" })); } },
    devices, inspection: ask, documents: ask, urls: { customer: "https://site.test", partner: "https://partners.test", studio: "https://studio.test" },
  });
  const relay = new OutboxRelay(inbox.events, bus);
  const happen = async (type: string, id: string) => { const e = newEvent(type, "test", id, {}); await inbox.keep(e); await relay.drain(); return e; };
  return { sent, pushed, state, devices, relay, happen, inbox };
}

test("a scheduled inspection: e-mail, WhatsApp with consent, and both phones; an event given twice is told once", async () => {
  const s = await service();
  const event = await s.happen("InspectionScheduled", "JOB-1");
  assert.deepEqual(s.sent.map((n) => [n.channel, n.to]), [["email", "asha@example.test"], ["whatsapp", "+919876543210"]]);
  assert.match(s.sent[0]!.text, /10:00 am IST/i);
  assert.deepEqual(s.pushed.map((p) => p.to).sort(), ["token-asha", "token-ravi"]);
  assert.ok(!JSON.stringify(s.pushed.find((p) => p.to === "token-ravi")).includes("Asha"), "the inspector's phone does not show who the customer is");
  assert.equal((await s.devices.get("DEV-asha"))?.data.pushToken, null, "a phone without the app is not tried again");
  await s.inbox.keep(event);
  await s.relay.drain();
  assert.equal(s.sent.length, 2);
});

test("quotes: every invited vendor hears of a lead without the customer; the customer of a quote; the vendor of the yes", async () => {
  const s = await service();
  await s.happen("QuoteRequested", "QR-1");
  assert.deepEqual(s.sent.map((n) => n.to), ["vik@example.test", "mina@example.test"]);
  assert.ok(s.sent.every((n) => !/asha|bathroom/i.test(n.subject + n.text)));
  await s.happen("VendorQuoteReceived", "Q-1");
  assert.equal(s.sent[2]!.to, "asha@example.test");
  assert.match(s.sent[2]!.text, /decide: https:\/\/studio\.test\n/);
  await s.happen("VendorQuoteAccepted", "PRJ-1");
  assert.equal(s.sent[3]!.to, "vik@example.test");
});

test("nothing for a record that is gone, or an event nobody is told about", async () => {
  const s = await service();
  for (const [type, id] of [["ReportDelivered", "JOB-404"], ["QuoteRequested", "QR-404"], ["VendorQuoteReceived", "Q-404"], ["FindingReviewed", "JOB-1"]] as const) await s.happen(type, id);
  assert.deepEqual([s.sent.length, s.pushed.length, (await s.inbox.events.pending(10)).length], [0, 0, 0]);
});

async function waitsAndRepeatsNothing(inbox: Inbox, dueNow: () => Promise<void>) {
  const s = await service(inbox), { error } = console;
  console.error = () => {};
  try {
    s.state.refuse = "mina@example.test";
    await s.happen("QuoteRequested", "QR-1");
    assert.deepEqual(s.sent.map((n) => n.to), ["vik@example.test"]);
    s.state.refuse = "";
    s.state.away = true;
    await dueNow();
    await s.relay.drain();
    s.state.away = false;
    await dueNow();
    await s.relay.drain();
    assert.deepEqual(s.sent.map((n) => n.to), ["vik@example.test", "mina@example.test"], "nobody is written to twice");
    assert.equal((await inbox.events.pending(10)).length, 0);
  } finally {
    console.error = error;
  }
}

test("a provider or a service that is away makes the message wait", async () => {
  const inbox = new MemoryInbox();
  await waitsAndRepeatsNothing(inbox, async () => { for (const e of inbox.events.events) e.claimedUntil = 0; });
});

test("the same in PostgreSQL", { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  try {
    await migrate(pool, "service", new URL("../migrations/", import.meta.url));
    await pool.query("truncate platform.outbox");
    const inbox = new PgInbox(pool);
    await waitsAndRepeatsNothing(inbox, async () => { await pool.query("update platform.outbox set claimed_until = now() - interval '1 second' where delivered_at is null"); });
    const e = newEvent("ReportDelivered", "test", "JOB-1", {});
    await inbox.keep(e);
    await inbox.keep(e);
    assert.equal((await inbox.events.pending(10)).length, 1);
  } finally {
    await pool.end();
  }
});

test("malformed messages are left out", () => {
  const eventId = randomUUID();
  for (const bad of [null, "not json", "null", JSON.stringify({ eventType: "X" }), JSON.stringify({ eventId: "1", eventType: "X", aggregateId: "J" })]) assert.equal(parseEnvelope(bad), null);
  assert.deepEqual(parseEnvelope(JSON.stringify({ eventId, eventType: "ReportDelivered", aggregateId: "JOB-1", payload: { a: 1 } }))?.payload, { a: 1 });
});
