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
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-cat-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
  studio: { enabled: true },
};
const stores = memoryStores();
let server: Server, closed: Server, base = "", off = "";
const start = async (c: Config) => {
  const s = createApp(c, stores, createIntegrations(c)).app.listen(0);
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
const day = new Date().toISOString().slice(0, 10);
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
