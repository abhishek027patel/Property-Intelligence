import { test } from "node:test";
import assert from "node:assert/strict";
import { EventBus, NoopPublisher, newEvent } from "../src/platform/events.ts";
import { MemoryOutbox, MemoryStore } from "../src/platform/store.ts";
import { ExpoPushSender, LogPushSender } from "../src/platform/push.ts";
import { customerMessage, inspectorMessage, registerCustomerPush, registerInspectorPush } from "../src/modules/notifications/mobile-push.ts";
import type { Device } from "../src/domain/mobile.ts";
import type { InspectorProfile } from "../src/domain/inspectors.ts";
import type { OpsJob } from "../src/domain/operations.ts";

test("Expo push: batches, sends the token from the project, marks dead tokens", async () => {
  const bodies: unknown[] = [];
  let auth: string | null = null;
  const sender = new ExpoPushSender({
    accessToken: "expo-secret",
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      auth = new Headers(init?.headers).get("authorization");
      return new Response(JSON.stringify({ data: [{ status: "ok" }, { status: "error", details: { error: "DeviceNotRegistered" } }] }));
    },
  });
  const results = await sender.send([
    { to: "ExponentPushToken[a]", title: "T", body: "B", data: { jobId: "J1" } },
    { to: "ExponentPushToken[b]", title: "T", body: "B", data: { jobId: "J1" } },
  ]);
  assert.equal(auth, "Bearer expo-secret");
  assert.equal((bodies[0] as { channelId: string }[])[0]?.channelId, "jobs");
  assert.deepEqual(results.map((r) => [r.ok, r.unregistered]), [[true, false], [false, true]]);
});

test("inspector messages name the property and time, never the customer", () => {
  const m = inspectorMessage({ id: "JOB-1", propertyTitle: "2 BHK, Vijay Nagar", city: "Indore", scheduledAt: "2026-12-21T05:30:00.000Z" }, "assigned");
  assert.equal(m.title, "Inspection scheduled");
  assert.match(m.body, /2 BHK, Vijay Nagar, Indore · Mon, 21 Dec, 11:00\s?am IST/i);
  assert.deepEqual(m.data, { jobId: "JOB-1", kind: "assigned" });
  assert.match(inspectorMessage({ id: "JOB-1", propertyTitle: "P", city: "C", scheduledAt: null }, "returned").body, /what to fix/);
});

test("scheduling a job pushes to the assigned inspector's active phones and drops dead tokens", async () => {
  const outbox = new MemoryOutbox();
  const jobs = new MemoryStore<OpsJob>(outbox);
  const inspectors = new MemoryStore<InspectorProfile>(outbox);
  const devices = new MemoryStore<Device>(outbox);
  await jobs.save("JOB-7", { id: "JOB-7", propertyTitle: "Villa", city: "Indore", customerName: "Asha Rao", scheduledAt: null, inspectorId: "INS-02" } as OpsJob, 0);
  await inspectors.save("INS-02", { id: "INS-02", name: "R", cities: [], qualifications: [], active: true, userId: "kc-user-2", unavailable: [], dailyCapacity: 3 }, 0);
  const device = (id: string, userId: string, pushToken: string | null, status: Device["status"] = "ACTIVE"): Device => ({ id, userId, installationId: id, app: "inspector", platform: "android", appVersion: "0.2.0", name: id, pushToken, status, createdAt: "", lastSeenAt: "", removedAt: null, removedBy: null });
  await devices.save("D1", device("D1", "kc-user-2", "tok-live"), 0);
  await devices.save("D2", device("D2", "kc-user-2", "tok-dead"), 0);
  await devices.save("D3", device("D3", "kc-user-2", "tok-removed", "REMOVED"), 0);
  await devices.save("D4", device("D4", "someone-else", "tok-other"), 0);
  const push = new LogPushSender();
  const dead = { send: async (m: Parameters<typeof push.send>[0]) => { await push.send(m); return m.map((x) => ({ to: x.to, ok: x.to !== "tok-dead", unregistered: x.to === "tok-dead" })); } };
  const bus = new EventBus(new NoopPublisher());
  registerInspectorPush(bus, dead, { jobs, inspectors, devices });
  await bus.dispatch(newEvent("InspectionScheduled", "operations", "JOB-7", {}, null));
  assert.deepEqual(push.sent.map((m) => m.to).sort(), ["tok-dead", "tok-live"]);
  assert.equal(JSON.stringify(push.sent).includes("Asha"), false, "no customer name");
  assert.equal((await devices.get("D2"))?.data.pushToken, null, "dead token cleared");
  assert.equal((await devices.get("D1"))?.data.pushToken, "tok-live");
});

test("customers get scheduled, report-ready and cancelled messages on their own phones only", async () => {
  const outbox = new MemoryOutbox();
  const jobs = new MemoryStore<OpsJob>(outbox);
  const devices = new MemoryStore<Device>(outbox);
  await jobs.save("JOB-8", { id: "JOB-8", propertyId: "P-8", propertyTitle: "Flat 4B", city: "Pune", customerName: "C", customerId: "cust-1", scheduledAt: null, inspectorId: null } as OpsJob, 0);
  await jobs.save("JOB-S", { id: "JOB-S", propertyId: "P-S", propertyTitle: "Sample", city: "Pune", customerName: "S", scheduledAt: null, inspectorId: null } as OpsJob, 0);
  const d = (id: string, userId: string, app: Device["app"]): Device => ({ id, userId, installationId: id, app, platform: "ios", appVersion: "0.1.0", name: id, pushToken: `tok-${id}`, status: "ACTIVE", createdAt: "", lastSeenAt: "", removedAt: null, removedBy: null });
  await devices.save("C1", d("C1", "cust-1", "customer"), 0);
  await devices.save("C2", d("C2", "cust-1", "inspector"), 0);
  await devices.save("C3", d("C3", "cust-2", "customer"), 0);
  const push = new LogPushSender();
  const bus = new EventBus(new NoopPublisher());
  registerCustomerPush(bus, push, { jobs, devices });
  await bus.dispatch(newEvent("ReportDelivered", "operations", "JOB-8", {}, null));
  await bus.dispatch(newEvent("ReportDelivered", "operations", "JOB-S", {}, null));
  assert.deepEqual(push.sent.map((m) => m.to), ["tok-C1"], "the customer app on the customer's phone only; sample jobs send nothing");
  assert.equal(push.sent[0]?.title, "Your report is ready");
  assert.deepEqual(push.sent[0]?.data, { propertyId: "P-8", kind: "report-ready" });
  assert.match(customerMessage({ propertyId: "P", propertyTitle: "Flat", scheduledAt: null }, "scheduled").body, /time to be confirmed/);
});
