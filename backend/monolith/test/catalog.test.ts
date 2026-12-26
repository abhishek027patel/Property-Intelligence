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
import express from "express";
import { todayInIndia } from "../src/domain/format.ts";
import { catalogRouter } from "../src/modules/catalog/catalog-module.ts";
import { boxGlb } from "../../../packages/domain/test/helpers/box-glb.ts";
import { SharedCache } from "../src/platform/cache.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import { MemoryShortLived } from "./helpers/short-lived.ts";

process.env.NODE_ENV = "test";
const config: Config = {
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: true, llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-cat-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
  studio: { enabled: true },
};
// With the cache on: every step below must show at once, whatever was kept before it.
const stores = memoryStores(), kept = new MemoryShortLived();
let server: Server, closed: Server, base = "", off = "";
const start = async (c: Config) => {
  const s = createApp(c, stores, createIntegrations(c), { cache: new SharedCache(kept) }).app.listen(0);
  await new Promise((resolve) => s.once("listening", resolve));
  return s;
};
const urlOf = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

before(async () => {
  await seedSampleData(stores);
  server = await start(config);
  closed = await start({ ...config, studio: { enabled: false } });
  [base, off] = [urlOf(server), urlOf(closed)];
});
after(() => { server.close(); closed.close(); });

async function call(method: string, path: string, o: { body?: unknown; role?: string; version?: number; at?: string } = {}) {
  const res = await fetch((o.at ?? base) + path, { method, headers: { "content-type": "application/json", "x-actor-role": o.role ?? "platform_admin", "x-actor-id": `u-${o.role ?? "admin"}`, "x-actor-name": "Test staff", "idempotency-key": randomUUID(), ...(o.version ? { "if-match": `"${o.version}"` } : {}) }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const day = todayInIndia();
/** Synthetic product. */
const sofa = { name: "Test sofa", type: "SOFA", brand: null, width: 2000, depth: 900, height: 800, sizeSource: "Measured in a test", description: "", variants: [{ id: "grey", name: "Grey", colour: "#8A8D91" }], prices: [{ amountInr: 40000, city: "Indore", source: "Told by a test shop", checkedOn: day }], seller: null, rights: { basis: "CC0", author: "Test maker", sourceUrl: "https://example.com/sofa", proof: "Private proof note", checkedOn: day, endsOn: null } };

test("from a draft to customers: written, checked, published, found, retired", async () => {
  const made = await call("POST", "/v1/admin/design-products", { body: sofa, role: "vendor_manager" });
  assert.deepEqual([made.status, made.body.status, made.body.missing], [201, "DRAFT", []]);
  const id = made.body.id, move = (m: string, version: number, role?: string, note?: string) => call("POST", `/v1/admin/design-products/${id}/status`, { body: { move: m, note }, version, role });
  const find = async (q = "") => (await call("GET", `/v1/design-products${q}`, { role: "customer" })).body.products as { id: string; price: { amountInr: number } | null }[];
  assert.deepEqual(await find(), [], "drafts are never shown");
  assert.equal((await move("SUBMIT", 1, "vendor_manager")).body.status, "REVIEW");
  assert.equal((await move("PUBLISH", 2, "vendor_manager")).status, 403, "writing is not publishing");
  assert.equal((await move("PUBLISH", 1)).status, 412);
  assert.equal((await move("PUBLISH", 2)).body.status, "PUBLISHED");
  const [shown] = await find("?type=SOFA&maxWidth=2100&city=Indore&maxPriceInr=45000");
  assert.deepEqual([shown!.id, shown!.price!.amountInr], [id, 40000]);
  assert.ok(!JSON.stringify(shown).includes("Private proof") && !JSON.stringify(shown).includes("Test staff"));
  assert.deepEqual(await find("?maxWidth=1500"), []);
  // A new price goes live; a new size does not until someone checked it.
  assert.equal((await call("PUT", `/v1/admin/design-products/${id}`, { body: { ...sofa, prices: [{ ...sofa.prices[0], amountInr: 38000 }] }, version: 3 })).body.status, "PUBLISHED");
  assert.equal((await call("PUT", `/v1/admin/design-products/${id}`, { body: { ...sofa, width: 2050 }, version: 4 })).body.status, "REVIEW");
  assert.deepEqual(await find(), []);
  assert.equal((await move("RETIRE", 5)).status, 422, "needs a reason");
  assert.equal((await move("RETIRE", 5, undefined, "No longer made")).body.status, "RETIRED");
  assert.equal((await call("PUT", `/v1/admin/design-products/${id}`, { body: sofa, version: 6 })).status, 409);
});

test("incomplete, paid or unproven entries are refused", async () => {
  assert.equal((await call("POST", "/v1/admin/design-products", { body: { ...sofa, width: 0 } })).status, 422);
  assert.ok([400, 422].includes((await call("POST", "/v1/admin/design-products", { body: { ...sofa, rights: { ...sofa.rights, basis: "ROYALTY_FREE" } } })).status));
  const { body } = await call("POST", "/v1/admin/design-products", { body: { ...sofa, brand: "Test brand", rights: { ...sofa.rights, proof: "" } } });
  assert.equal(body.missing.length, 2, "saved as a draft, with what is missing");
  const sent = await call("POST", `/v1/admin/design-products/${body.id}/status`, { body: { move: "SUBMIT" }, version: 1 });
  assert.equal(sent.status, 422);
  assert.match(JSON.stringify(sent.body), /written permission/);
});

test("only the right people: staff routes for staff, products for customers, nothing while the Studio is off", async () => {
  for (const role of ["customer", "operations", "inspector"]) assert.equal((await call("GET", "/v1/admin/design-products", { role })).status, 403, role);
  assert.equal((await call("GET", "/v1/design-products", { role: "customer", at: off })).status, 404);
  assert.equal((await call("GET", "/v1/admin/design-products", { at: off })).status, 200, "staff can prepare it before opening");
});

test("a 3D model: uploaded, checked from its own bytes, seen by customers only once published", async () => {
  const id = (await call("POST", "/v1/admin/design-products", { body: sofa })).body.id as string, path = `/v1/admin/design-products/${id}`;
  const upload = async (quality: string, bytes: Uint8Array) => {
    const slot = await call("POST", `${path}/model-files`, { body: { quality, sizeBytes: bytes.byteLength } });
    assert.equal(slot.status, 201);
    const url = new URL(slot.body.uploadUrl), put = await fetch(base + url.pathname + url.search, { method: "PUT", headers: { "content-type": "model/gltf-binary" }, body: Buffer.from(bytes) });
    assert.equal(put.status, 201);
    return slot.body.file as string;
  };
  const attach = async (a: Uint8Array, b: Uint8Array, version: number, role?: string) => call("PUT", `${path}/model`, { body: { phone: await upload("phone", a), full: await upload("full", b), colourPart: "cloth", sourceName: "test-sofa.glb" }, version, role });
  const good = boxGlb(2, 0.8, 0.9);
  assert.equal((await call("POST", `${path}/model-files`, { body: { quality: "phone", sizeBytes: 5_000_000 } })).status, 422, "too large");
  assert.equal((await call("POST", `${path}/model-files`, { body: { quality: "phone", sizeBytes: 500 }, role: "customer" })).status, 403);
  assert.equal((await call("PUT", `${path}/model`, { body: { phone: randomUUID(), full: randomUUID(), colourPart: null, sourceName: "x" }, version: 1 })).status, 409, "nothing uploaded");
  const small = await attach(good, boxGlb(1, 0.8, 0.9), 1);
  assert.equal(small.status, 422);
  assert.match(small.body.detail, /1,000 mm in width/);
  assert.equal((await attach(Buffer.from("not a model at all, just words in a file"), good, 1)).status, 422);
  const saved = await attach(good, good, 1);
  assert.deepEqual([saved.status, saved.body.model.width, saved.body.model.materials, saved.body.missing], [200, 2000, ["cloth"], []]);

  const file = (role: string, of = `/v1/design-products/${id}`, at = base) => fetch(`${at}${of}/model/phone`, { headers: { "x-actor-role": role, "x-actor-id": "u-1", "x-actor-name": "Test" } });
  assert.equal((await file("customer")).status, 404, "a draft is not shown");
  assert.equal((await file("customer", path)).status, 403);
  assert.equal((await file("vendor_manager", path)).status, 200);
  await call("POST", `${path}/status`, { body: { move: "SUBMIT" }, version: 2 });
  await call("POST", `${path}/status`, { body: { move: "PUBLISH" }, version: 3 });
  const got = await file("customer");
  assert.deepEqual([got.status, got.headers.get("content-type"), Buffer.from(await got.arrayBuffer()).equals(Buffer.from(good))], [200, "model/gltf-binary", true]);
  assert.match(got.headers.get("cache-control") ?? "", /^private,.*immutable/);
  assert.equal((await file("customer", undefined, off)).status, 404, "the Studio is off");
  const chosen = await call("GET", `/v1/design-products/chosen?ids=${id},PRD-00000000`, { role: "customer" });
  assert.deepEqual([chosen.body.products.length, chosen.body.products[0].model.colourPart], [1, "cloth"]);
  assert.ok(!JSON.stringify(chosen.body).includes("catalog/") && !JSON.stringify(chosen.body).includes("test-sofa"), "no storage names");

  // A new size no longer goes with the model, and taking the model away needs a new check.
  assert.match((await call("PUT", path, { body: { ...sofa, width: 2300 }, version: 4 })).body.missing.join(" "), /not the size of the product/);
  assert.equal((await call("PUT", path, { body: sofa, version: 5 })).body.status, "REVIEW");
  assert.equal((await call("POST", `${path}/status`, { body: { move: "PUBLISH" }, version: 6 })).status, 200);
  const none = await call("DELETE", `${path}/model`, { version: 7 });
  assert.deepEqual([none.status, none.body.status, none.body.model], [200, "REVIEW", null]);
});

test("a chosen product in a design: saved with it, its price in the parts list, gone from it once retired", async () => {
  const id = (await call("POST", "/v1/admin/design-products", { body: { ...sofa, seller: { name: "Test shop", url: null } } })).body.id as string;
  for (const [move, version] of [["SUBMIT", 1], ["PUBLISH", 2]] as const) await call("POST", `/v1/admin/design-products/${id}/status`, { body: { move }, version });
  const design = (await call("POST", "/v1/design-briefs", { role: "customer", body: { brief: "A 2BHK", propertyId: null, useReportData: false } })).body.view.design.id as string, path = `/v1/designs/${design}/versions`;
  const save = (baseVersion: number, set: object) => call("POST", path, { role: "customer", body: { baseVersion, summary: "Test change.", patch: [{ op: "updateItem", id: "sofa", set }] } });
  assert.ok((await save(1, { product: { id: "../../etc", variantId: "grey" } })).status >= 400);
  const saved = await save(1, { name: "Test sofa", width: 2000, depth: 900, height: 800, finish: "Grey", product: { id, variantId: "grey" } });
  assert.deepEqual([saved.status, saved.body.version.data.items.find((i: { id: string }) => i.id === "sofa").product.id], [201, id]);
  const line = async () => (await call("GET", `${path}/2/parts?city=Indore`, { role: "customer" })).body.lines.find((l: { product: string | null }) => l.product);
  const seen = await line();
  assert.deepEqual([seen.seen.amountInr, seen.seen.seller.name, seen.estimate], [40000, "Test shop", null]);
  await call("POST", `/v1/admin/design-products/${id}/status`, { body: { move: "RETIRE", note: "No longer made" }, version: 3 });
  assert.equal((await line()).seen, null);
});

test("the published list is read from the database once, then kept", async () => {
  kept.kept.clear();
  let reads = 0;
  const { find } = stores.products;
  stores.products.find = (...args) => { reads++; return find.apply(stores.products, args); };
  try {
    const first = await call("GET", "/v1/design-products", { role: "customer" }), again = await call("GET", "/v1/design-products", { role: "customer" });
    assert.deepEqual([reads, again.body], [1, first.body]);
  } finally {
    stores.products.find = find;
  }
});

test("shortly after midnight in India, today's date is not in the future", async () => {
  // 00:30 on 27 December in India is still the evening of the 26th in UTC.
  const app = express().use(express.json(), (_req, res, next) => { res.locals.actor = { id: "u", name: "Test staff", email: null, roles: ["platform_admin"] }; next(); });
  app.use(catalogRouter({ products: memoryStores().products, storage: createIntegrations(config).storage, scanner: createIntegrations(config).scanner!, studio: true, now: () => new Date("2026-12-26T19:00:00Z") }));
  app.use((error: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => { res.status(error.status ?? 500).end(); });
  const night = app.listen(0);
  await new Promise((r) => night.once("listening", r));
  try {
    const add = async (date: string) => (await call("POST", "/v1/admin/design-products", { at: urlOf(night), body: { ...sofa, prices: [{ ...sofa.prices[0], checkedOn: date }], rights: { ...sofa.rights, checkedOn: date } } })).status;
    assert.deepEqual([await add("2026-12-27"), await add("2026-12-28")], [201, 422]);
  } finally {
    night.close();
  }
});
