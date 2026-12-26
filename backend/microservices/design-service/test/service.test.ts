import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryRateLimitStore } from "../../../monolith/src/http/rate-limit-store.ts";
import { DESIGN_CHANGE_PROMPT_VERSION } from "../../../monolith/src/modules/design/design-assistant.ts";
import { LocalDiskStorage } from "../../../monolith/src/platform/local-storage.ts";
import { NoScanner } from "../../../monolith/src/platform/malware.ts";
import { MemoryOutbox, MemoryStore } from "../../../monolith/src/platform/store.ts";
import { createApp, followMerge, type Stores } from "../src/app.ts";
import { peers } from "../../../monolith/src/platform/service-kit.ts";
import { openQuotes, PEERS, propertySource, RemoteDesignAi, rateSource, reportSource } from "../src/peers.ts";

process.env.NODE_ENV = "test";
const TOKEN = "between-services", OWNER = "cust-1";
const listen = (s: Server) => new Promise<string>((resolve) => s.listen(0, () => resolve(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));

/* The other services, as far as the Studio asks them. */
const property = { id: "P1", type: "Villa", location: "Indore", createdBy: OWNER, mergedInto: null };
const finding = { id: "F-1", title: "Damp wall in the kitchen", system: "Plumbing", location: "Kitchen", severity: "HIGH", lifecycle: "OPEN", evidence: [] };
const answers: Record<string, unknown> = {
  [`/internal/customers/${OWNER}/properties`]: { properties: [property, { ...property, id: "P0", mergedInto: "P1" }] },
  "/internal/properties/P1": property,
  "/internal/properties/P1/report": { title: "The villa", location: "Indore", findings: [finding] },
  "/internal/properties/P1/rooms": { rooms: [{ id: "R1", room: "Living room", lengthM: "5.6", widthM: "4.2", heightM: "2.9" }, { id: "R2", room: "Kitchen", lengthM: "3.1", widthM: "2.6", heightM: "2.9" }] },
  "/internal/cost-items": { items: [] },
};
const asked: { path: string; body: unknown }[] = [];
let down = false;
const others = createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const p of req) parts.push(p as Buffer);
  const path = decodeURIComponent(req.url ?? "");
  asked.push({ path: `${req.method} ${path}`, body: parts.length ? JSON.parse(Buffer.concat(parts).toString()) : null });
  assert.equal(req.headers["x-internal-token"], TOKEN);
  const open = /^\/internal\/designs\/(.+)\/open-quotes$/.exec(path), answer = open ? { open: open[1] === busy } : answers[path];
  res.writeHead(down ? 503 : answer ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(answer ?? {}));
});
let busy = "", base = "", stores: Stores, ai: RemoteDesignAi, server: Server;

const memory = (): Stores => { const o = new MemoryOutbox(); return { designs: new MemoryStore(o), versions: new MemoryStore(o), images: new MemoryStore(o), renders: new MemoryStore(o), products: new MemoryStore(o) }; };
async function start(enabled: boolean, own = memory()) {
  const url = `http://127.0.0.1:${(others.address() as AddressInfo).port}`, ask = peers(PEERS, { property: url, inspection: url, documents: url, ai: url }, TOKEN), model = new RemoteDesignAi(ask.ai, DESIGN_CHANGE_PROMPT_VERSION);
  const app = createApp({
    studio: { enabled, aiDailyLimit: 1, render: { token: "w".repeat(32), perDay: 5 } }, customerAppUrl: "http://site.test", internalToken: TOKEN, stores: own, counter: new MemoryRateLimitStore(), ai: model,
    storage: new LocalDiskStorage({ root: mkdtempSync(join(tmpdir(), "pi-design-")), publicBaseUrl: "http://api.test", signingKey: "k".repeat(32) }), scanner: new NoScanner("off"),
    properties: propertySource(ask.property), report: reportSource(ask.property, ask.inspection), rates: rateSource(ask.documents), openQuotes: openQuotes(ask.documents),
  });
  const s = createServer(app);
  return { s, url: await listen(s), model };
}
before(async () => {
  await listen(others);
  stores = memory();
  const made = await start(true, stores);
  ({ s: server, url: base, model: ai } = made);
});
after(() => { server.close(); others.close(); });

type Answer = { status: number; headers: Headers; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any -- answers of many shapes, checked field by field
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = { "x-actor-id": OWNER, "x-actor-role": "customer" }, at = base): Promise<Answer> {
  const res = await fetch(at + path, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}
const internal = (method: string, path: string, body?: unknown, token = TOKEN) => call(method, `/internal/${path}`, body, { "x-internal-token": token });
const audit = (a: Answer) => JSON.parse(Buffer.from(a.headers.get("x-audit-detail") ?? "", "base64url").toString("utf8") || "null");
const newDesign = async (title: string, more: object = {}) => (await call("POST", "/v1/designs", { title, template: "2bhk", ...more })).body.design.id as string;

test("closed: every address of the Studio answers 404, and privacy still works", async () => {
  const off = await start(false);
  for (const path of ["/v1/designs", "/v1/design-templates", "/v1/design-properties", "/v1/design-products", "/v1/designs/DES-1/images"]) assert.equal((await call("GET", path, undefined, undefined, off.url)).status, 404, path);
  assert.equal((await call("POST", "/v1/render-jobs/claim", undefined, { authorization: `Bearer ${"w".repeat(32)}` }, off.url)).status, 404);
  assert.equal((await call("GET", `/internal/privacy/customers/${OWNER}`, undefined, { "x-internal-token": TOKEN }, off.url)).status, 200);
  off.s.close();
});

test("the gateway says who calls; nobody else gets in", async () => {
  assert.equal((await call("GET", "/v1/designs", undefined, {})).status, 401);
  assert.equal((await call("GET", "/v1/designs", undefined, { "x-actor-id": "x", "x-actor-role": "emperor" })).status, 401);
  assert.equal((await call("GET", "/v1/designs", undefined, { "x-actor-id": "v", "x-actor-role": "vendor" })).status, 403);
  assert.equal((await internal("GET", `privacy/customers/${OWNER}`, undefined, "wrong")).status, 403);
  assert.equal((await call("POST", "/internal/design-owner", {})).status, 403);
});

test("a design starts from the report, and opens without it when the other services are away", async () => {
  const offered = await call("GET", "/v1/design-properties");
  assert.deepEqual(offered.body.properties, [{ propertyId: "P1", title: "The villa", location: "Indore", measuredRooms: 2, openFindings: 1 }]);
  assert.equal((await call("POST", "/v1/designs", { title: "Ours", propertyId: "P1" })).status, 422, "only with the owner's agreement");
  const made = await call("POST", "/v1/designs", { title: "Ours", propertyId: "P1", useReportData: true });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.version.data.rooms.length, 2);
  assert.equal(made.body.report.url, "http://site.test/properties/P1/report");
  assert.deepEqual(audit(made), { before: null, after: null, action: "Design created; the owner agreed to use the property's report", entityType: "design", entityId: made.body.design.id });

  down = true;
  const id = made.body.design.id as string, open = await call("GET", `/v1/designs/${id}`);
  assert.equal(open.status, 200);
  assert.equal(open.body.report, null);
  assert.equal((await call("POST", `/v1/designs/${id}/messages`, { baseVersion: 1, message: "add a sofa in the living room" })).status, 200, "the chat goes on");
  const parts = await call("GET", `/v1/designs/${id}/versions/1/parts`);
  assert.equal(parts.status, 503, "a price is never made up");
  assert.equal((await call("DELETE", `/v1/designs/${id}`)).status, 503, "makers might be quoting");
  down = false;
});

test("a design is not deleted while makers quote on it", async () => {
  const id = await newDesign("Busy");
  busy = id;
  assert.equal((await call("DELETE", `/v1/designs/${id}`)).status, 409);
  busy = "";
  const gone = await call("DELETE", `/v1/designs/${id}`);
  assert.equal(gone.status, 204);
  assert.equal(audit(gone).action, "Design deleted by the owner");
});

test("makers get the chosen parts and nothing else of the design", async () => {
  const id = await newDesign("Private name"), { lines } = (await call("GET", `/v1/designs/${id}/versions/1/parts?city=Indore`)).body as { lines: { id: string; name: string }[] };
  const request = { version: 1, category: "Interior works", partIds: [lines.find((l) => /wardrobe/i.test(l.name))!.id], city: "Indore", note: "", consent: true };
  asked.length = 0;
  const ask = await internal("POST", "quote-ask", { designId: id, ownerId: OWNER, request, rates: [], properties: [] });
  assert.equal(ask.status, 200, JSON.stringify(ask.body));
  assert.equal(ask.body.design.parts.length, 1);
  assert.ok(!JSON.stringify(ask.body).includes("Private name"));
  assert.deepEqual(asked, [], "answered without asking any other service");
  assert.equal((await internal("POST", "quote-ask", { designId: id, ownerId: "someone", request, rates: [], properties: [] })).status, 404);
  assert.deepEqual((await internal("POST", "quote-ask", { designId: id, ownerId: OWNER, request: { version: "1" }, rates: [], properties: [] })).body.errors.map((e: { field: string }) => e.field), ["version", "category", "partIds", "consent"]);
  assert.equal((await internal("POST", "quote-ask", { designId: id, ownerId: OWNER, request: { ...request, consent: false }, rates: [], properties: [] })).status, 422);
  assert.equal((await internal("POST", "design-owner", { ownerId: OWNER, designId: id })).status, 200);
  assert.equal((await internal("POST", "design-owner", { ownerId: "someone", designId: id })).status, 404);
});

test("the AI answers only when ai-service has the same prompt and a provider, and its use is written down there", async () => {
  const id = await newDesign("Chat"), say = (message: string, baseVersion = 1) => call("POST", `/v1/designs/${id}/messages`, { baseVersion, message }), hard = "make it feel like a monsoon evening in Coorg";
  const state = "/internal/ai/design-change";
  answers[state] = { promptVersion: "design-change-v0", provider: "stand-in" };
  await ai.refresh();
  assert.equal((await say(hard)).body.by, "rules");
  answers[state] = { promptVersion: DESIGN_CHANGE_PROMPT_VERSION, provider: "stand-in" };
  await ai.refresh();
  asked.length = 0;
  answers[state] = { text: JSON.stringify({ changes: [], reply: "Shall I use darker wood?", notDone: [] }), provider: "stand-in", model: "m", inputTokens: 5, outputTokens: 5, latencyMs: 5 };
  answers["/internal/ai/calls"] = {};
  const said = await say(hard);
  assert.deepEqual([said.body.by, said.body.notes], ["ai", "Shall I use darker wood?"]);
  const sent = asked.find((a) => a.path === `POST ${state}`)!.body as { message: string; promptVersion: string };
  assert.ok(sent.message.includes(hard) && !sent.message.includes("Chat") && !JSON.stringify(sent).includes(OWNER));
  assert.equal((asked.find((a) => a.path === "POST /internal/ai/calls")!.body as { status: string }).status, "ok");
  assert.match((await say(hard)).body.notes, /used today's AI changes/);
});

test("a merge takes the design along, also when it is told twice", async () => {
  const id = (await call("POST", "/v1/designs", { title: "Moves", propertyId: "P1", useReportData: true })).body.design.id as string, event = { eventType: "PropertiesMerged", payload: { from: "P1", into: "P7" } };
  await followMerge(stores, { ...event, eventType: "PropertyCreated" });
  assert.equal((await stores.designs.get(id))!.data.link!.propertyId, "P1");
  await followMerge(stores, event);
  await followMerge(stores, event);
  assert.equal((await stores.designs.get(id))!.data.link!.propertyId, "P7");
});

test("privacy: the export has every design, and a deletion can be run again", async () => {
  const mine = (await internal("GET", `privacy/customers/${OWNER}`)).body as { designs: { title: string }[]; designPhotos: unknown[]; designImagesMade: unknown[]; deletion: { count: number; line: string } };
  assert.ok(mine.designs.some((d) => d.title === "Private name"));
  assert.equal(mine.deletion.count, mine.designs.length);
  assert.match(mine.deletion.line, /^\d designs in the Design Studio, with every saved version\.$/);
  assert.equal((await internal("POST", `privacy/customers/${OWNER}/erase`, { requestId: "nonsense" })).status, 400);
  for (let i = 0; i < 2; i++) assert.equal((await internal("POST", `privacy/customers/${OWNER}/erase`, { requestId: "DEL-ABCD1234" })).status, 200);
  assert.ok(![...(await stores.designs.list()), ...(await stores.versions.list())].some((r) => JSON.stringify(r.data).includes(OWNER) || JSON.stringify(r.data).includes("Private name")));
  assert.equal((await internal("GET", `privacy/customers/${OWNER}`)).body.deletion, null);
});
