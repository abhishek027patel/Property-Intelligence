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
import type { ServiceCategory, Vendor } from "../src/domain/vendors.ts";
import { createIntegrations } from "../src/platform/integrations.ts";

process.env.NODE_ENV = "test";
const config: Config = {
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: true, llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-dq-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
  studio: { enabled: true },
};
const stores = memoryStores();
let server: Server, base = "";
const start = async (c: Config) => {
  const s = createApp(c, stores, createIntegrations(c)).app.listen(0);
  await new Promise((resolve) => s.once("listening", resolve));
  return s;
};
const urlOf = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

/** Synthetic vendor, approved by staff. */
const vendor = (id: string, categories: ServiceCategory[]): Vendor => ({ id, userId: `u-${id}`, email: null, businessName: `Test maker ${id}`, contactName: "Test", phone: "+919876543210", gstin: null, categories, cities: ["Indore"], yearsInBusiness: 5, about: "", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", documents: [], businessVerified: { at: "2026-12-01", by: "t", note: "" }, licences: [], platformApproved: { at: "2026-12-01", by: "t", note: "" }, suspended: null });
before(async () => {
  await seedSampleData(stores);
  for (const v of [vendor("V1", ["Carpentry"]), vendor("V2", ["Carpentry", "Painting"])]) await stores.vendors.save(v.id, v, 0);
  server = await start(config);
  base = urlOf(server);
});
after(() => server.close());

async function call(method: string, path: string, body?: unknown, actor = "cust-1", role = "customer", at = base) {
  const res = await fetch(at + path, { method, headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": actor, "x-actor-name": actor, "idempotency-key": randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const newDesign = async () => (await call("POST", "/v1/design-briefs", { brief: "A calm 2BHK in light oak" })).body.view.design.id as string;
const parts = async (id: string) => (await call("GET", `/v1/designs/${id}/versions/1/parts`)).body.lines as { id: string; part: string }[];
const quote = { lines: [{ description: "Wardrobe, made and fitted", amountInr: 60_000 }], gstIncluded: true, validUntil: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10), startWithinDays: 7, durationDays: 10, warrantyMonths: 12, warrantyTerms: "Hinges and shutters", notes: "" };

test("from parts to an accepted quote and finished work, for a design without a property", async () => {
  const id = await newDesign(), wardrobes = (await parts(id)).filter((l) => l.part === "WARDROBE").map((l) => l.id);
  const ask = { version: 1, category: "Carpentry", partIds: wardrobes, city: "Indore", note: "Plywood, not particle board.", consent: true };
  const path = `/v1/designs/${id}/quote-requests`;
  assert.equal((await call("POST", path, { ...ask, consent: false })).status, 422);
  assert.equal((await call("POST", path, { ...ask, city: "" })).status, 422);
  assert.equal((await call("POST", path, ask, "someone-else")).status, 404);
  assert.equal((await call("POST", path, { ...ask, version: 5 })).status, 404);
  const nobody = await call("POST", path, { ...ask, city: "Pune" });
  assert.equal(nobody.status, 422);
  assert.match(nobody.body.detail, /No approved carpentry makers work in Pune/);

  const asked = await call("POST", path, ask);
  assert.equal(asked.status, 201, JSON.stringify(asked.body));
  assert.equal(asked.body.invitedCount, 2);
  assert.equal(asked.body.invitedVendorIds, undefined);
  assert.equal((await call("POST", path, ask)).status, 409, "one open request per trade");

  // The maker sees parts and nothing about the customer or the plan.
  const [lead] = (await call("GET", "/v1/partner/leads", undefined, "u-V1", "vendor")).body;
  assert.equal(lead.design.parts.length, wardrobes.length);
  assert.doesNotMatch(JSON.stringify(lead), new RegExp(`${id}|cust-1|light oak|"x"|openings|estimate`));

  // Later changes to the design do not change what is being quoted.
  await call("POST", `/v1/designs/${id}/messages`, { baseVersion: 1, message: "Remove the wardrobe in bedroom 2" });
  assert.equal((await call("GET", `/v1/partner/leads/${lead.id}`, undefined, "u-V1", "vendor")).body.design.parts.length, wardrobes.length);
  assert.equal((await call("DELETE", `/v1/designs/${id}`)).status, 409, "not while makers are quoting");

  const q = await call("POST", `/v1/partner/leads/${lead.id}/quotes`, quote, "u-V1", "vendor");
  assert.equal(q.status, 201, JSON.stringify(q.body));
  const seen = (await call("GET", path)).body;
  assert.equal(seen.requests[0].quotes[0].totalInr, 60_000);
  assert.equal(seen.requests[0].quotes[0].againstEstimate, null, "no rates, so nothing to compare with");

  const accept = `/v1/quote-requests/${lead.id}/accept`;
  assert.equal((await call("POST", accept, { quoteId: q.body.id })).body.type?.includes("contact-needed") ?? false, true, "the maker needs a way to reach the customer");
  assert.equal((await call("POST", accept, { quoteId: q.body.id, phone: "12345" })).status, 400);
  const project = await call("POST", accept, { quoteId: q.body.id, phone: "+919812345678" });
  assert.equal(project.status, 201, JSON.stringify(project.body));
  assert.equal(project.body.propertyId, null);
  assert.equal(project.body.customerContact.phone, "+919812345678");
  assert.equal((await call("GET", path)).body.projects.length, 1);

  // To the end: no Passport entry, because there is no property.
  const act = (action: object, actor = "u-V1", role = "vendor") => call("POST", role === "vendor" ? `/v1/partner/projects/${project.body.id}/actions` : `/v1/projects/${project.body.id}/actions`, action, actor, role);
  assert.equal((await act({ type: "SET_MILESTONES", milestones: [{ title: "Make and fit", amountInr: 60_000, dueOn: quote.validUntil }] })).status, 200);
  assert.equal((await act({ type: "START" })).status, 200);
  const milestone = (await call("GET", `/v1/projects/${project.body.id}`)).body.milestones[0].id;
  await act({ type: "MILESTONE_DONE", milestoneId: milestone });
  const entries = (await stores.passportEntries.list()).length;
  const file = { id: "PF-T", vendorId: "V1", purpose: "completion" as const, fileName: "done.jpg", contentType: "image/jpeg", sizeBytes: 1, sha256: "", objectKey: "x", stored: true, uploadedAt: "" };
  await stores.partnerFiles.save(file.id, file, 0);
  await act({ type: "ADD_COMPLETION_FILE", fileId: file.id, fileName: file.fileName, note: "Fitted" });
  const done = await act({ type: "MARK_COMPLETED", note: "All wardrobes fitted" });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const confirmed = await act({ type: "CONFIRM_COMPLETION" }, "cust-1", "customer");
  assert.equal(confirmed.body.status, "COMPLETION_CONFIRMED", JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.passportEntryId, null);
  assert.equal((await stores.passportEntries.list()).length, entries);
});

test("a closed request frees the trade and the design; switched off, there is nothing", async () => {
  const id = await newDesign(), paint = (await parts(id)).filter((l) => l.part === "WALL_PAINT").map((l) => l.id);
  const path = `/v1/designs/${id}/quote-requests`, ask = { version: 1, category: "Painting", partIds: paint, city: "indore", consent: true };
  const r = await call("POST", path, ask);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await call("POST", `/v1/quote-requests/${r.body.id}/close`, { reason: "" })).status, 200);
  assert.equal((await call("POST", path, ask)).status, 201);
  const off = await start({ ...config, studio: { enabled: false } });
  assert.equal((await call("GET", path, undefined, "cust-1", "customer", urlOf(off))).status, 404);
  assert.equal((await call("POST", path, ask, "cust-1", "customer", urlOf(off))).status, 404);
  off.close();
});
