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

process.env.NODE_ENV = "test";
const config: Config = {
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: true, llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-design-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
  studio: { enabled: true },
};
const stores = memoryStores();
const OWNER = "cust-report";
let server: Server, base = "";

/** A property of OWNER with a job, the inspector's rooms and, when delivered, a report with a damp finding. */
async function property(id: string, status: "DELIVERED" | "QA_REVIEW", rooms: [string, string, string][]) {
  const sample = (await stores.workspaces.get("PI-IND-2026-000184"))!.data;
  const job = (await stores.opsJobs.list())[0]!.data;
  await stores.properties.save(id, { id, title: "3 BHK Apartment", location: "Indore", type: "Apartment", source: id, sourceMode: "manual", intent: "BUY", bedrooms: "3", area: null, createdBy: OWNER, createdAt: "2026-12-01T00:00:00Z", consentAcceptedAt: "2026-12-01T00:00:00Z" } as never, 0);
  await stores.opsJobs.save(`JOB-${id}`, { ...job, id: `JOB-${id}`, propertyId: id, status }, 0);
  await stores.drafts.save(`JOB-${id}`, { jobId: `JOB-${id}`, checkedInAt: null, results: {}, submittedAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", rooms: rooms.map(([room, lengthM, widthM], i) => ({ id: `R${i}`, room, lengthM, widthM, heightM: "2.9" })) } as never, 0);
  if (status === "DELIVERED") await stores.workspaces.save(id, { ...sample, isSample: false, property: { ...sample.property, id } }, 0);
}
before(async () => {
  await seedSampleData(stores);
  await property("PROP-A", "DELIVERED", [["Living room", "5.6", "4.2"], ["Kitchen", "3.1", "2.6"], ["Primary bedroom", "4.2", "3.65"]]);
  await property("PROP-B", "DELIVERED", []);
  await property("PROP-C", "QA_REVIEW", [["Kitchen", "3", "3"]]);
  const { app } = createApp(config, stores, createIntegrations(config));
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, body?: unknown, actor = OWNER) {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-actor-role": "customer", "x-actor-id": actor, "idempotency-key": randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const brief = { brief: "A calm home in light oak", propertyId: "PROP-A", useReportData: true };

test("only delivered reports of the customer's own properties are offered", async () => {
  const mine = await call("GET", "/v1/design-properties");
  assert.deepEqual(mine.body.properties.map((p: { propertyId: string; measuredRooms: number }) => [p.propertyId, p.measuredRooms]).sort(), [["PROP-A", 3], ["PROP-B", 0]]);
  assert.deepEqual((await call("GET", "/v1/design-properties", undefined, "someone-else")).body.properties, []);
});

test("a report needs the owner, their agreement and a delivery", async () => {
  assert.equal((await call("POST", "/v1/design-briefs", { ...brief, useReportData: false })).status, 422);
  assert.equal((await call("POST", "/v1/design-briefs", brief, "someone-else")).status, 404);
  assert.equal((await call("POST", "/v1/design-briefs", { ...brief, propertyId: "PROP-C" })).status, 409, "not before QA and delivery");
});

test("a design uses the measured rooms, carries the report's notes, and can go back to version 1", async () => {
  const made = await call("POST", "/v1/design-briefs", brief);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const v1 = made.body.view, id = v1.design.id as string;
  assert.match(v1.version.summary, /^Started from the room sizes your inspector measured\./);
  assert.deepEqual(v1.version.data.rooms.map((r: { width: number; depth: number; measurement: string }) => [r.width, r.depth, r.measurement]), [[5600, 4200, "INSPECTOR"], [3100, 2600, "INSPECTOR"], [4200, 3650, "INSPECTOR"]]);
  assert.equal(v1.report.url, "http://localhost:3000/properties/PROP-A/report");
  const damp = v1.report.notes.find((n: { findingId: string }) => n.findingId === "F-014");
  assert.equal(damp.roomName, "Primary bedroom");

  for (const path of [`/v1/designs/${id}`, `/v1/designs/${id}/versions/1`]) assert.deepEqual((await call("GET", path)).body.check.errors, [], path);

  const v2 = await call("POST", `/v1/designs/${id}/messages`, { baseVersion: 1, message: "Add a study desk to the primary bedroom" });
  assert.match(v2.body.notes, /The report has a finding in Primary bedroom/);
  assert.ok(v2.body.view, "a note informs, it never blocks");

  // A whole design file: going back works, the arrangement notice stays, and a measured size cannot be edited.
  const { layout: _layout, ...data } = v1.version.data;
  const v3 = await call("POST", `/v1/designs/${id}/versions`, { baseVersion: 2, data });
  assert.equal(v3.status, 201, JSON.stringify(v3.body));
  assert.equal(v3.body.version.data.layout, "SIDE_BY_SIDE");
  assert.equal((await call("POST", `/v1/designs/${id}/versions`, { baseVersion: 3, patch: [{ op: "updateRoom", id: "room-1", set: { width: 5000 } }] })).status, 422);
});

test("the owner joins the rooms up; the plan then says who arranged it, and a saved size still cannot change", async () => {
  const id = (await call("POST", "/v1/design-briefs", brief)).body.view.design.id as string;
  const said = await call("POST", `/v1/designs/${id}/messages`, { baseVersion: 1, message: "The kitchen is to the right of the living room and the primary bedroom is below the living room" });
  assert.equal(said.body.by, "rules");
  assert.equal(said.body.view.version.data.layout, "BY_OWNER");
  const door = await call("POST", `/v1/designs/${id}/messages`, { baseVersion: 2, message: "Add a door between the kitchen and the living room" });
  assert.equal(door.body.view.version.data.openings.length, 1);
  const bedroom = door.body.view.version.data.rooms[2];
  const apart = await call("POST", `/v1/designs/${id}/versions`, { baseVersion: 3, patch: [{ op: "turnRoom", id: bedroom.id }, { op: "moveRoom", id: bedroom.id, x: 20000, y: 20000 }] });
  assert.equal(apart.status, 201, JSON.stringify(apart.body));
  assert.equal(apart.body.version.data.layout, "SIDE_BY_SIDE");
  assert.deepEqual([apart.body.version.data.rooms[2].width, apart.body.version.data.rooms[2].depth], [bedroom.depth, bedroom.width]);
  assert.equal((await call("POST", `/v1/designs/${id}/versions`, { baseVersion: 4, patch: [{ op: "moveRoom", id: "ghost", x: 0, y: 0 }] })).status, 422);
});

test("findings are never stored in the design, and leave when the owner stops using the report", async () => {
  const id = (await call("POST", "/v1/design-briefs", brief)).body.view.design.id as string;
  assert.doesNotMatch(JSON.stringify((await stores.designVersions.list()).map((v) => v.data)), /moisture/i);
  assert.equal((await call("DELETE", `/v1/designs/${id}/report`, undefined, "someone-else")).status, 404);
  assert.equal((await call("DELETE", `/v1/designs/${id}/report`)).status, 204);
  const now = (await call("GET", `/v1/designs/${id}`)).body;
  assert.equal(now.report, null);
  assert.equal(now.version.data.rooms.length, 3);
  assert.deepEqual(now.check.errors, []);
});

test("a report without room sizes starts from a template and says so", async () => {
  const r = await call("POST", "/v1/design-briefs", { ...brief, brief: "A calm 2BHK in light oak", propertyId: "PROP-B" });
  assert.equal(r.status, 201);
  assert.match(r.body.notes, /did not record room sizes/);
  assert.ok(r.body.view.report.notes.length > 0);
  assert.ok(r.body.view.version.data.rooms.every((x: { measurement: string }) => x.measurement === "ESTIMATED"));
});

test("parts and cost: quantities from the design, prices only from the cost library, the property's city first", async () => {
  const id = (await call("POST", "/v1/design-briefs", brief)).body.view.design.id as string;
  const path = `/v1/designs/${id}/versions/1/parts`;
  const before = (await call("GET", path)).body;
  assert.equal(before.city, "Indore");
  assert.equal(before.furniture.range, null, "no rate, no price");
  assert.ok(before.furniture.lines > 0);

  // Test rates, added the way an admin adds them.
  const add = (o: object) => fetch(`${base}/v1/admin/cost-library`, { method: "POST", headers: { "content-type": "application/json", "x-actor-role": "platform_admin", "x-actor-id": "admin", "idempotency-key": randomUUID() }, body: JSON.stringify({ title: "Test sofa", system: "Interior", unit: "piece", minPerUnit: 1000, maxPerUnit: 2000, cities: [], assumptions: "a test assumption", exclusions: "delivery", confidence: "LOW", source: "Test data", active: true, design: "SOFA", ...o }) });
  assert.equal((await add({})).status, 201);
  assert.equal((await add({ title: "Test sofa, Indore", cities: ["Indore"], minPerUnit: 3000, maxPerUnit: 4000 })).status, 201);
  assert.equal((await add({ unit: "job" })).status, 422, "a unit the list cannot count");
  assert.equal((await add({ design: "SPACESHIP" })).status, 400);

  const sofa = (b: { lines: { part: string; estimate: { range: object; basis: string } | null }[] }) => b.lines.find((l) => l.part === "SOFA")!.estimate!;
  const local = (await call("GET", path)).body;
  assert.deepEqual(sofa(local).range, { min: 3000, max: 4000 });
  assert.match(sofa(local).basis, /Not a quote/);
  assert.equal(local.furniture.priced, 1);
  assert.deepEqual(sofa((await call("GET", `${path}?city=Pune`)).body).range, { min: 1000, max: 2000 });
  assert.doesNotMatch(JSON.stringify(local), /updatedBy/);

  assert.equal((await call("GET", path, undefined, "someone-else")).status, 404);
  assert.equal((await call("GET", `/v1/designs/${id}/versions/9/parts`)).status, 404);
});

test("north: said in the chat, kept through later versions, and the damp wall is then known", async () => {
  const id = (await call("POST", "/v1/design-briefs", brief)).body.view.design.id as string;
  const say = async (baseVersion: number, message: string) => (await call("POST", `/v1/designs/${id}/messages`, { baseVersion, message })).body;
  const damp = (v: { report: { notes: { findingId: string; wall: string | null; advice: string }[] } }) => v.report.notes.find((n) => n.findingId === "F-014")!;
  assert.equal(damp((await say(1, "North is to the right")).view).wall, null, "the bedroom is not joined up yet");
  const joined = await say(2, "The primary bedroom is below the living room");
  assert.equal(joined.view.version.data.north, "E");
  assert.equal(damp(joined.view).wall, "E");
  assert.match(damp(joined.view).advice, /the north wall is the right wall of Primary bedroom/);
  const back = await call("POST", `/v1/designs/${id}/versions`, { baseVersion: 3, data: joined.view.version.data });
  assert.equal(back.body.version.data.north, "E", "going back to a version keeps its north");
  assert.equal((await call("POST", `/v1/designs/${id}/versions`, { baseVersion: 4, patch: [{ op: "setNorth", side: "UP" }] })).status, 400);
});
