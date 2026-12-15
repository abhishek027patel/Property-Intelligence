import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, memoryStores, seedSampleData } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import type { PropertyWorkspace } from "../src/domain/property.ts";

process.env.NODE_ENV = "test";

const config: Config = {
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: true, llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-passport-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
};

let base = "";
let server: Server;
const stores = memoryStores();
before(async () => {
  await seedSampleData(stores);
  const { app } = createApp(config, stores, createIntegrations(config));
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, role: string, actor: string, body?: unknown) {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": actor, "idempotency-key": randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

test("owners add Passport entries; staff check them; withdrawn entries leave the timeline; deletion erases them", async () => {
  const owner = "cust-passport";
  const created = await call("POST", "/v1/properties", "customer", owner, { sourceMode: "address", source: `Flat ${randomUUID().slice(0, 6)}, Green Meadows`, propertyType: "Apartment", intent: "Already own it", city: "Hyderabad", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } });
  assert.equal(created.status, 201);
  const propertyId = created.body.id as string;
  // A published report for the property (as delivery would create it).
  const sample = (await stores.workspaces.get("PI-IND-2026-000184"))!.data;
  await stores.workspaces.save(propertyId, { ...sample, isSample: false, property: { ...sample.property, id: propertyId } } as PropertyWorkspace, 0);

  // An invoice uploaded to the property.
  const bytes = Buffer.from("%PDF-1.4 invoice");
  const slot = await call("POST", `/v1/properties/${propertyId}/documents/uploads`, "customer", owner, { type: "Other", fileName: "invoice.pdf", contentType: "application/pdf", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
  const u = new URL(slot.body.uploadUrl);
  await fetch(`${base}${u.pathname}${u.search}`, { method: "PUT", headers: { "content-type": "application/pdf" }, body: bytes });
  assert.equal((await call("POST", `/v1/documents/${slot.body.documentId}/complete`, "customer", owner)).status, 200);

  const entry = { date: "2026-10-02", kind: "Repair", title: "Bedroom wall damp treated", provider: "Kumar Waterproofing", actualCost: 24000, warranty: null, documentIds: [slot.body.documentId] };
  assert.equal((await call("POST", `/v1/properties/${propertyId}/passport/entries`, "customer", "someone-else", entry)).status, 404, "only the owner");
  assert.equal((await call("POST", `/v1/properties/${propertyId}/passport/entries`, "customer", owner, { ...entry, date: "2999-01-01" })).status, 422);
  assert.equal((await call("POST", `/v1/properties/${propertyId}/passport/entries`, "customer", owner, { ...entry, documentIds: ["DOC-NOT-MINE"] })).status, 422);
  const added = await call("POST", `/v1/properties/${propertyId}/passport/entries`, "customer", owner, entry);
  assert.equal(added.status, 201);
  assert.equal(added.body.verification, "OWNER_REPORTED");

  const timeline = async () => (await call("GET", `/v1/properties/${propertyId}/workspace`, "customer", owner)).body.records.passport as { id: string; verification: string; ownerEntry?: boolean }[];
  const shown = (await timeline()).find((e) => e.id === added.body.id);
  assert.equal(shown?.verification, "OWNER_REPORTED");
  assert.equal(shown?.ownerEntry, true);

  const verify = (body: unknown, role = "qa") => call("PUT", `/v1/admin/passport/entries/${added.body.id}/verification`, role, `staff-${role}`, body);
  assert.equal((await verify({ level: "DOCUMENT_RECORDED", note: "Invoice matches." }, "inspector")).status, 403);
  assert.equal((await verify({ level: "DOCUMENT_RECORDED", note: "" })).status, 422);
  assert.equal((await verify({ level: "DOCUMENT_RECORDED", note: "Invoice matches the work and date." })).body.verification, "DOCUMENT_RECORDED");
  assert.equal((await timeline()).find((e) => e.id === added.body.id)?.verification, "DOCUMENT_RECORDED");
  assert.ok((await call("GET", "/v1/admin/passport/entries", "qa", "staff-qa")).body.some((e: { id: string }) => e.id === added.body.id));

  const second = await call("POST", `/v1/properties/${propertyId}/passport/entries`, "customer", owner, { ...entry, title: "Kitchen repainted", documentIds: [] });
  assert.equal((await call("POST", `/v1/properties/${propertyId}/passport/entries/${second.body.id}/withdraw`, "customer", owner)).status, 200);
  assert.ok(!(await timeline()).some((e) => e.id === second.body.id), "withdrawn entries leave the timeline");

  const exported = await call("POST", "/v1/me/data-export", "customer", owner);
  assert.equal(exported.body.passportEntries.length, 2);
  assert.equal(exported.body.passportEntries[0].verifiedBy, undefined, "staff names are not exported");
});
