import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, memoryStores, seedSampleData } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import { versionKey } from "../src/modules/design/design-module.ts";

process.env.NODE_ENV = "test";

const config = (enabled: boolean): Config => ({
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: true, llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-design-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
  studio: { enabled },
});

const servers: Server[] = [];
const stores = memoryStores();
let on = "", off = "";
async function start(enabled: boolean) {
  const { app } = createApp(config(enabled), enabled ? stores : memoryStores(), createIntegrations(config(enabled)));
  const server = app.listen(0);
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
before(async () => {
  await seedSampleData(stores);
  on = await start(true);
  off = await start(false);
});
after(() => servers.forEach((s) => s.close()));

async function call(base: string, method: string, path: string, actor: string, body?: unknown, role = "customer") {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": actor, "idempotency-key": randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

test("while the Studio is off, every design route answers 404", async () => {
  for (const [method, path] of [["GET", "/v1/designs"], ["POST", "/v1/designs"], ["GET", "/v1/design-templates"], ["GET", "/v1/designs/DES-x"], ["POST", "/v1/designs/DES-x/versions"]] as const) {
    const r = await call(off, method, path, "cust-off", method === "POST" ? { title: "x" } : undefined);
    assert.equal(r.status, 404, `${method} ${path}`);
  }
});

test("owners create designs from templates, save checked versions and go back to any version", async () => {
  const owner = "cust-design";
  const templates = await call(on, "GET", "/v1/design-templates", owner);
  assert.ok(templates.body.templates.some((t: { id: string }) => t.id === "2bhk"));
  assert.equal((await call(on, "POST", "/v1/designs", owner, { title: "  ", template: "2bhk" })).status, 422);
  assert.equal((await call(on, "POST", "/v1/designs", owner, { title: "Flat", template: "castle" })).status, 422);
  assert.equal((await call(on, "POST", "/v1/designs", owner, { title: "Flat", template: "2bhk" }, "qa")).status, 403, "customers only");

  const created = await call(on, "POST", "/v1/designs", owner, { title: "Calm modern 2BHK", template: "2bhk" });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.design.id as string;
  assert.equal(created.body.version.version, 1);
  assert.equal(created.body.summary.areaM2, 80);
  assert.deepEqual(created.body.labels, ["CONCEPTUAL", "APPROXIMATE"]);
  assert.equal(created.headers.get("cache-control"), "private, no-store");

  assert.equal((await call(on, "GET", `/v1/designs/${id}`, "someone-else")).status, 404, "only the owner");

  // A patch: bigger sofa and a desk.
  const v2 = await call(on, "POST", `/v1/designs/${id}/versions`, owner, {
    baseVersion: 1, summary: "Bigger sofa, study desk",
    patch: [{ op: "updateItem", id: "sofa", set: { width: 2400 } }, { op: "addItem", item: { id: "desk", roomId: "bed2", type: "DESK", name: "Study desk", x: 2600, y: 4750, width: 1200, depth: 550, height: 750, rotation: 0, status: "PROPOSED", finish: null } }],
  });
  assert.equal(v2.status, 201, JSON.stringify(v2.body));
  assert.equal(v2.body.version.version, 2);
  assert.equal(v2.body.design.latestVersion, 2);

  // An edit made on an old version is refused, not merged silently.
  assert.equal((await call(on, "POST", `/v1/designs/${id}/versions`, owner, { baseVersion: 1, patch: [{ op: "setStyle", style: null }] })).status, 409);
  // A change that breaks the geometry is refused with the reasons; the design stays at version 2.
  const bad = await call(on, "POST", `/v1/designs/${id}/versions`, owner, { baseVersion: 2, patch: [{ op: "updateItem", id: "sofa", set: { x: 4000 } }] });
  assert.equal(bad.status, 422);
  assert.ok(bad.body.errors.some((e: { code: string }) => e.code === "outside-room"));
  // Unknown ids too.
  assert.equal((await call(on, "POST", `/v1/designs/${id}/versions`, owner, { baseVersion: 2, patch: [{ op: "removeItem", id: "ghost" }] })).status, 422);
  // The inspector's measurement cannot be claimed in an edit.
  const fake = await call(on, "POST", `/v1/designs/${id}/versions`, owner, { baseVersion: 2, patch: [{ op: "updateRoom", id: "living", set: { measurement: "INSPECTOR" } }] });
  assert.equal(fake.status, 422);
  assert.ok(fake.body.errors.some((e: { code: string }) => e.code === "measurement-source"));
  assert.equal((await call(on, "POST", `/v1/designs/${id}/versions`, owner, { baseVersion: 2 })).status, 400, "patch or data");

  const versions = await call(on, "GET", `/v1/designs/${id}/versions`, owner);
  assert.deepEqual(versions.body.versions.map((v: { version: number }) => v.version), [2, 1]);
  const first = await call(on, "GET", `/v1/designs/${id}/versions/1`, owner);
  assert.equal(first.body.version.data.items.find((i: { id: string }) => i.id === "sofa").width, 2200, "version 1 is kept as it was");
  assert.equal((await call(on, "GET", `/v1/designs/${id}/versions/9`, owner)).status, 404);

  const renamed = await call(on, "PATCH", `/v1/designs/${id}`, owner, { title: "Our flat" });
  assert.equal(renamed.body.title, "Our flat");
  const list = await call(on, "GET", "/v1/designs", owner);
  assert.equal(list.body.designs[0].title, "Our flat");
  assert.equal(list.body.designs[0].latestVersion, 2);

  // Events never carry the plan.
  const events = (stores.outbox as unknown as { events: { event: { eventType: string } }[] }).events.map((e) => e.event).filter((e) => e.eventType.startsWith("Design"));
  assert.ok(events.some((e) => e.eventType === "DesignVersionSaved"));
  assert.ok(!JSON.stringify(events).includes("Study desk") && !JSON.stringify(events).includes("2400"), "no plan data in events");

  // Deleting clears every version's plan.
  assert.equal((await call(on, "DELETE", `/v1/designs/${id}`, owner)).status, 204);
  assert.equal((await call(on, "GET", `/v1/designs/${id}`, owner)).status, 404);
  assert.equal((await stores.designVersions.get(versionKey(id, 1)))!.data.data, null);
  assert.equal((await stores.designVersions.get(versionKey(id, 2)))!.data.data, null);
});

test("the chat message is kept with its version, exported, and cleared with the design", async () => {
  const owner = "cust-design-chat";
  const patch = [{ op: "setStyle", style: { name: "Calm light oak", notes: "" } }];
  const created = await call(on, "POST", "/v1/designs", owner, { title: "Chat", template: "2bhk", request: "A calm 2BHK in oak", patch, summary: "Style set to Calm light oak." });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.design.id as string;
  assert.equal(created.body.version.source, "PROMPT");
  assert.equal(created.body.version.request, "A calm 2BHK in oak");
  assert.equal(created.body.version.data.style.name, "Calm light oak");
  assert.equal(created.body.version.summary, "Started from “2BHK”. Style set to Calm light oak.");
  // A first change that does not fit is refused before anything is saved.
  const before = (await call(on, "GET", "/v1/designs", owner)).body.designs.length;
  assert.equal((await call(on, "POST", "/v1/designs", owner, { title: "Bad", template: "2bhk", patch: [{ op: "updateItem", id: "sofa", set: { x: 5000 } }] })).status, 422);
  assert.equal((await call(on, "GET", "/v1/designs", owner)).body.designs.length, before);

  await call(on, "POST", `/v1/designs/${id}/versions`, owner, { baseVersion: 1, request: "secret words about my home", patch: [{ op: "removeItem", id: "tv" }] });
  const versions = await call(on, "GET", `/v1/designs/${id}/versions`, owner);
  assert.deepEqual(versions.body.versions.map((v: { request: string }) => v.request), ["secret words about my home", "A calm 2BHK in oak"]);
  assert.ok(!JSON.stringify((stores.outbox as unknown as { events: unknown[] }).events).includes("secret words"), "not in events");
  const exported = await call(on, "POST", "/v1/me/data-export", owner);
  assert.deepEqual(exported.body.designs[0].messages, ["A calm 2BHK in oak", "secret words about my home"]);
  await call(on, "DELETE", `/v1/designs/${id}`, owner);
  assert.equal((await stores.designVersions.get(versionKey(id, 2)))!.data.request, null);
});

test("a save that stopped half-way does not block the design", async () => {
  const owner = "cust-design-orphan";
  const id = (await call(on, "POST", "/v1/designs", owner, { title: "Orphan", template: "2bhk" })).body.design.id as string;
  const v1 = (await stores.designVersions.get(versionKey(id, 1)))!.data;
  const save = () => call(on, "POST", `/v1/designs/${id}/versions`, owner, { baseVersion: 1, patch: [{ op: "removeItem", id: "tv" }] });
  // Version 2 exists but the design still says 1. Recent: it may be another tab, so this is a conflict.
  await stores.designVersions.save(versionKey(id, 2), { ...v1, version: 2, createdAt: new Date().toISOString() }, 0);
  assert.equal((await save()).status, 409);
  // Old: nobody is coming back for it, so it is replaced.
  await stores.designVersions.save(versionKey(id, 2), { ...v1, version: 2, createdAt: "2026-12-01T00:00:00.000Z" }, 1);
  const saved = await save();
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal(saved.body.design.latestVersion, 2);
  assert.equal(saved.body.version.data.items.some((i: { id: string }) => i.id === "tv"), false);
});

test("using a property's report needs ownership, the owner's agreement and a delivered report", async () => {
  const owner = "cust-design-link";
  const p = await call(on, "POST", "/v1/properties", owner, { sourceMode: "address", source: `Flat ${randomUUID().slice(0, 6)}, Lake View`, propertyType: "Apartment", intent: "Considering purchase", city: "Pune", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } });
  assert.equal(p.status, 201, JSON.stringify(p.body));
  const propertyId = p.body.id as string;
  assert.equal((await call(on, "POST", "/v1/designs", owner, { title: "Linked", template: "2bhk", propertyId })).status, 422, "agreement needed");
  assert.equal((await call(on, "POST", "/v1/designs", "not-the-owner", { title: "Linked", template: "2bhk", propertyId, useReportData: true })).status, 404);
  assert.equal((await call(on, "POST", "/v1/designs", owner, { title: "Linked", template: "2bhk", propertyId, useReportData: true })).status, 409, "nothing delivered yet");
  const sample = (await stores.workspaces.get("PI-IND-2026-000184"))!.data;
  await stores.workspaces.save(propertyId, { ...sample, isSample: false, property: { ...sample.property, id: propertyId } }, 0);
  const linked = await call(on, "POST", "/v1/designs", owner, { title: "Linked", template: "2bhk", propertyId, useReportData: true });
  assert.equal(linked.status, 201);
  assert.equal(linked.body.design.link.propertyId, propertyId);
  assert.ok(linked.body.design.link.consentAt);
});

test("designs are in the data export and erased with the account", async () => {
  const owner = "cust-design-privacy";
  const created = await call(on, "POST", "/v1/designs", owner, { title: "To export", template: "1bhk" });
  const id = created.body.design.id as string;
  const exported = await call(on, "POST", "/v1/me/data-export", owner);
  assert.equal(exported.status, 200);
  assert.equal(exported.body.designs.length, 1);
  assert.equal(exported.body.designs[0].latest.rooms.length, 4);

  const request = await call(on, "POST", "/v1/me/deletion-request", owner, { reason: "" });
  assert.equal(request.status, 201, JSON.stringify(request.body));
  const rid = request.body.id as string;
  const plan = await call(on, "GET", `/v1/admin/privacy/requests/${rid}`, "staff-sec", undefined, "security_admin");
  assert.ok(plan.body.plan.erase.some((e: string) => /Design Studio/.test(e)));
  const done = await call(on, "POST", `/v1/admin/privacy/requests/${rid}/complete`, "staff-sec", undefined, "security_admin");
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.request.outcome.designsErased, 1);
  const d = (await stores.designs.get(id))!.data;
  assert.equal(d.state, "ERASED");
  assert.notEqual(d.ownerId, owner);
  assert.equal((await stores.designVersions.get(versionKey(id, 1)))!.data.data, null);
});

test("a kitchen shape and a sliding wardrobe are saved, survive going back, and reach the parts list", async () => {
  const made = await call(on, "POST", "/v1/designs", "cust-fit", { title: "Fit", template: "2bhk" });
  assert.equal(made.status, 201);
  const id = made.body.design.id as string;
  const say = async (baseVersion: number, message: string) => (await call(on, "POST", `/v1/designs/${id}/messages`, "cust-fit", { baseVersion, message })).body;
  const l = await say(1, "Make the kitchen L-shaped");
  assert.equal(l.view.version.data.items.filter((i: { type: string }) => i.type === "KITCHEN_COUNTER").length, 2, l.notes);
  const s = await say(2, "Make the wardrobe in bedroom 2 sliding");
  const robe = s.view.version.data.items.find((i: { fit?: { front: string } }) => i.fit?.front === "SLIDING");
  assert.ok(robe);
  const back = await call(on, "POST", `/v1/designs/${id}/versions`, "cust-fit", { baseVersion: 3, data: s.view.version.data });
  assert.equal(back.status, 201, JSON.stringify(back.body));
  assert.deepEqual(back.body.version.data.items.find((i: { id: string }) => i.id === robe.id).fit, robe.fit);
  const bad = await call(on, "POST", `/v1/designs/${id}/versions`, "cust-fit", { baseVersion: 4, patch: [{ op: "updateItem", id: robe.id, set: { fit: { ...robe.fit, modules: [{ type: "HANGING", width: 5 }] } } }] });
  assert.equal(bad.status, 422);
  const parts = await call(on, "GET", `/v1/designs/${id}/versions/4/parts`, "cust-fit");
  assert.ok(parts.body.lines.some((x: { note: string | null }) => x.note?.includes("Sliding doors")));
});

test("finishes and lights are saved, survive going back to a version, and bad ones are refused", async () => {
  const c = await call(on, "POST", "/v1/designs", "looks", { title: "Looks", template: "2bhk" });
  const id = c.body.design.id, light = { id: "light-1", roomId: "kitchen", kind: "TASK", fixture: "PENDANT", x: 7000, y: 1500, heightMm: 2000, kelvin: 2700, brightness: 0.7 };
  const patch = [{ op: "setSurface", roomId: "kitchen", part: "floor", finish: { finishId: "marble", colours: ["#F2F1ED"], sizeMm: 800 } }, { op: "setLights", roomId: "kitchen", lights: [light] }];
  const v2 = await call(on, "POST", `/v1/designs/${id}/versions`, "looks", { baseVersion: 1, summary: "x", patch });
  assert.equal(v2.status, 201);
  const back = await call(on, "POST", `/v1/designs/${id}/versions`, "looks", { baseVersion: 2, summary: "same", data: v2.body.version.data });
  const data = back.body.version.data, kitchen = data.rooms.find((r: { id: string }) => r.id === "kitchen");
  assert.deepEqual([kitchen.surfaces.floor.finishId, data.lights], ["marble", [light]]);
  for (const bad of [{ op: "setSurface", roomId: "kitchen", part: "floor", finish: { finishId: "paint" } }, { op: "setSurface", roomId: "kitchen", part: "floor", finish: { finishId: "lava" } }, { op: "setLights", roomId: "kitchen", lights: [{ ...light, x: 0 }] }, { op: "setLights", roomId: "kitchen", lights: [{ ...light, kelvin: 90 }] }])
    assert.ok([400, 422].includes((await call(on, "POST", `/v1/designs/${id}/versions`, "looks", { baseVersion: 3, summary: "x", patch: [bad] })).status), JSON.stringify(bad));
});
