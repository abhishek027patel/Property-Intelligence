import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, memoryStores } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { DESIGN_CHANGE_FEATURE, type DesignChangeCase } from "../src/domain/ai-design-change.ts";
import { createIntegrations, type LlmRequest } from "../src/platform/integrations.ts";
import type { DesignAnswer, DesignView } from "../src/modules/design/design-module.ts";
import { loadCases } from "../scripts/ai-dataset.ts";
import { designCaseData } from "../scripts/design-cases.ts";

process.env.NODE_ENV = "test";
const config = (allowUnevaluated: boolean): Config => ({
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: false, llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-design-ai-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
  studio: { enabled: true, aiDailyLimit: 5 }, ai: { allowUnevaluated },
});

const servers: Server[] = [];
const sent: LlmRequest[] = [];
let next: string | Error = "";
let base = "", unreleased = "";
const stores = memoryStores();
const logged: unknown[] = [];
async function start(allow: boolean, s = stores) {
  const c = config(allow);
  const llm = { name: "stand-in", complete: async (r: LlmRequest) => { sent.push(r); if (next instanceof Error) throw next; return { text: next, provider: "stand-in", model: "m", inputTokens: 10, outputTokens: 5, latencyMs: 1 }; } };
  const { app } = createApp(c, { ...s, logAi: async (e) => void logged.push(e) }, { ...createIntegrations(c), llm });
  const server = app.listen(0);
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
before(async () => { base = await start(true); unreleased = await start(false, memoryStores()); });
after(() => servers.forEach((s) => s.close()));

async function post(path: string, actor: string, body: unknown, at = base) {
  const res = await fetch(at + path, { method: "POST", headers: { "content-type": "application/json", "x-actor-role": "customer", "x-actor-id": actor, "idempotency-key": randomUUID() }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as DesignAnswer & { design: DesignView["design"] } };
}
const make = async (actor: string, at = base) => (await post("/v1/designs", actor, { title: "Home of Asha at 12 Lake Road", template: "2bhk" }, at)).body.design.id as string;

test("a simple message is done by the rules, without a model call", async () => {
  const id = await make("a1"), calls = sent.length;
  const r = await post(`/v1/designs/${id}/messages`, "a1", { baseVersion: 1, message: "Make the sofa bigger" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.by, r.body.view!.version.version, r.body.view!.version.source, r.body.notes], ["rules", 2, "PROMPT", ""]);
  assert.equal(sent.length, calls);
});

test("other messages go to the model; its answer is checked, saved and explained", async () => {
  const id = await make("a2");
  next = JSON.stringify({ changes: [{ do: "add", type: "OTHER", name: "Pooja unit", room: "living", width: 600, depth: 450, height: 1500 }], reply: "It sits quietly by the wall.", notDone: ["change the balcony"] });
  const r = await post(`/v1/designs/${id}/messages`, "a2", { baseVersion: 1, message: "Humein ek pooja unit chahiye" });
  assert.deepEqual([r.body.by, r.body.view!.version.source, r.body.view!.version.summary], ["ai", "AI", "Added a pooja unit (600 mm wide) in Living and dining."]);
  assert.equal(r.body.notes, "It sits quietly by the wall.\nNot done: change the balcony");
  assert.equal(r.body.view!.version.request, "Humein ek pooja unit chahiye");
  // The model gets the plan and the message, never the design's name, the address or the customer; the log gets neither.
  const prompt = JSON.stringify(sent.at(-1));
  assert.ok(prompt.includes("Humein ek pooja unit") && prompt.includes("Living and dining"));
  assert.ok(!/Asha|Lake Road|a2"/.test(prompt));
  assert.ok(!JSON.stringify(logged).includes("pooja"));
  // An old version is refused before the model is called.
  const calls = sent.length;
  assert.equal((await post(`/v1/designs/${id}/messages`, "a2", { baseVersion: 1, message: "Humein ek aur chahiye" })).status, 409);
  assert.equal((await post(`/v1/designs/${id}/messages`, "someone", { baseVersion: 2, message: "Humein ek aur chahiye" })).status, 404);
  assert.equal(sent.length, calls);
});

test("an answer without changes saves nothing", async () => {
  const id = await make("a3");
  next = JSON.stringify({ changes: [], reply: "An engineer must check that wall first.", notDone: [] });
  const r = await post(`/v1/designs/${id}/messages`, "a3", { baseVersion: 1, message: "Knock down the kitchen wall" });
  assert.deepEqual([r.status, r.body.by, r.body.view, r.body.notes], [200, "ai", null, "An engineer must check that wall first."]);
});

test("when the model fails, the customer still gets what the rules can do, and is told", async () => {
  const id = await make("a4");
  next = new Error("provider down, key sk-secret");
  const r = await post(`/v1/designs/${id}/messages`, "a4", { baseVersion: 1, message: "Make the sofa bigger. Make it feel like Goa." });
  assert.deepEqual([r.status, r.body.by, r.body.view!.version.version], [200, "rules", 2]);
  assert.match(r.body.notes, /“Make it feel like Goa”[\s\S]*AI did not answer/);
  assert.ok(!JSON.stringify(r.body).includes("sk-secret"));
  next = "I would love to help!";
  assert.match((await post(`/v1/designs/${id}/messages`, "a4", { baseVersion: 2, message: "Make it feel like Goa" })).body.notes, /could not be used/);
});

test("the daily allowance stops model calls, not the Studio", async () => {
  const id = await make("a5");
  next = JSON.stringify({ changes: [], reply: "Ok.", notDone: [] });
  for (let i = 0; i < 5; i++) assert.equal((await post(`/v1/designs/${id}/messages`, "a5", { baseVersion: 1, message: `Goa vibes ${i}` })).body.by, "ai");
  const calls = sent.length;
  assert.match((await post(`/v1/designs/${id}/messages`, "a5", { baseVersion: 1, message: "Goa vibes again" })).body.notes, /today's AI changes/);
  assert.equal(sent.length, calls);
  assert.equal((await post(`/v1/designs/${id}/messages`, "a5", { baseVersion: 1, message: "remove the tv unit" })).body.view!.version.version, 2);
});

test("a brief starts a design with the model when it needs one", async () => {
  next = JSON.stringify({ changes: [{ do: "add", type: "BOOKSHELF", room: "living" }], reply: "Room for your books.", notDone: [] });
  const r = await post("/v1/design-briefs", "a6", { brief: "A 1BHK for someone who reads a lot" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.by, r.body.view!.design.title, r.body.view!.version.version, r.body.view!.ai], ["ai", "A 1BHK for someone who reads a lot", 1, true]);
  assert.ok(r.body.view!.version.data.items.some((i) => i.type === "BOOKSHELF"));
  const calls = sent.length;
  const simple = await post("/v1/design-briefs", "a6", { brief: "A calm 2BHK in light oak" });
  assert.deepEqual([simple.body.by, simple.body.view!.version.data.style!.name, sent.length], ["rules", "Calm light oak", calls]);
});

test("until the feature passes its evaluation, no message reaches a model", async () => {
  const id = await make("a7", unreleased), calls = sent.length;
  const r = await post(`/v1/designs/${id}/messages`, "a7", { baseVersion: 1, message: "Make it feel like Goa" }, unreleased);
  assert.deepEqual([r.body.by, r.body.view, r.body.notes], ["rules", null, "I could not do this yet: “Make it feel like Goa”."]);
  assert.equal(sent.length, calls);
});

test("the golden cases are valid: their plans, items and rooms exist", () => {
  const cases = loadCases<DesignChangeCase>(DESIGN_CHANGE_FEATURE);
  assert.ok(cases.length >= 15);
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  for (const c of cases) {
    const d = designCaseData(c), items = new Set(d.items.map((i) => i.id)), rooms = new Set(d.rooms.map((r) => r.id));
    for (const id of [...(c.expect.removed ?? []), ...(c.expect.changed ?? []).map((x) => x.id), ...(c.mayTouch ?? []), ...(c.existing ?? []), ...(c.selectedId ? [c.selectedId] : [])]) assert.ok(items.has(id), `${c.id}: item ${id}`);
    for (const x of [...(c.expect.surfaces ?? []), ...(c.expect.lights ?? [])]) assert.ok(rooms.has(x.room), `${c.id}: room ${x.room}`);
    for (const a of c.expect.added ?? []) { new RegExp(a.match); assert.ok(!a.room || rooms.has(a.room), `${c.id}: room ${a.room}`); }
  }
});
