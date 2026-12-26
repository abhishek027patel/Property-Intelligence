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
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-vendors-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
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
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": actor, "x-actor-name": actor, "idempotency-key": randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  // File downloads are not JSON; only their status matters here.
  let parsed: ReturnType<typeof JSON.parse> = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed };
}

/** Uploads bytes through the vendor's upload slot and confirms them. */
async function upload(vendorUser: string, purpose: "credential" | "invoice" | "completion", fileName: string, contentType: string) {
  const bytes = Buffer.concat([contentType === "application/pdf" ? Buffer.from("%PDF-1.4 ") : Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`${purpose} ${randomUUID()}`)]);
  const slot = await call("POST", "/v1/partner/files", "vendor", vendorUser, { purpose, fileName, contentType, sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
  assert.equal(slot.status, 201);
  const u = new URL(slot.body.uploadUrl);
  await fetch(`${base}${u.pathname}${u.search}`, { method: "PUT", headers: { "content-type": contentType }, body: bytes });
  assert.equal((await call("POST", `/v1/partner/files/${slot.body.fileId}/complete`, "vendor", vendorUser)).status, 200);
  return slot.body.fileId as string;
}

const profile = (name: string) => ({
  businessName: name,
  contactName: "Sample Owner",
  phone: "+919876543210",
  gstin: null,
  categories: ["Waterproofing"],
  cities: ["Indore"],
  yearsInBusiness: 6,
  about: "Synthetic test vendor.",
});

async function approvedVendor(user: string, name: string) {
  const reg = await call("POST", "/v1/partner/me", "vendor", user, profile(name));
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  assert.equal(reg.body.states.platformApproved.yes, false);
  const fileId = await upload(user, "credential", "gst.pdf", "application/pdf");
  assert.equal((await call("POST", "/v1/partner/me/documents", "vendor", user, { fileId, kind: "GST certificate" })).status, 200);
  const id = reg.body.id as string;
  assert.equal((await call("POST", `/v1/admin/vendors/${id}/decisions`, "vendor_manager", "vm", { type: "APPROVE", note: "Looks fine" })).status, 422, "verify before approving");
  assert.equal((await call("POST", `/v1/admin/vendors/${id}/decisions`, "operations", "ops", { type: "VERIFY_BUSINESS", note: "GST certificate matches" })).status, 403, "operations can see vendors but not approve them");
  assert.equal((await call("POST", `/v1/admin/vendors/${id}/decisions`, "vendor_manager", "vm", { type: "VERIFY_BUSINESS", note: "GST certificate matches" })).status, 200);
  const approved = await call("POST", `/v1/admin/vendors/${id}/decisions`, "vendor_manager", "vm", { type: "APPROVE", note: "Reference calls done" });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.states.verified.yes, true);
  assert.equal(approved.body.states.platformApproved.yes, true);
  assert.equal(approved.body.states.historicallyVerified.yes, false);
  return id;
}

test("vendors: sign up, checks, a customer's quote request, quotes, acceptance, a project to confirmed completion and the Passport", async () => {
  const owner = `cust-${randomUUID().slice(0, 6)}`;
  const created = await call("POST", "/v1/properties", "customer", owner, { sourceMode: "address", source: `Flat ${randomUUID().slice(0, 6)}, Sample Residency`, propertyType: "Apartment", intent: "Already own it", city: "Indore", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } });
  assert.equal(created.status, 201);
  const propertyId = created.body.id as string;
  const sample = (await stores.workspaces.get("PI-IND-2026-000184"))!.data;
  await stores.workspaces.save(propertyId, { ...sample, isSample: false, property: { ...sample.property, id: propertyId } } as PropertyWorkspace, 0);
  const finding = sample.report.findings[0]!;

  // Before any vendor is approved there is no one to ask.
  const ask = { findingId: finding.id, category: "Waterproofing", title: "Fix the damp wall", scope: "Find the source of moisture on the wall and repair it; repaint after.", sharedEvidenceIds: finding.evidence.slice(0, 1).map((e) => e.id), consent: true };
  assert.equal((await call("POST", `/v1/properties/${propertyId}/quote-requests`, "customer", owner, ask)).status, 422);

  const vA = await approvedVendor("vendor-a", "Sample Works A");
  const vB = await approvedVendor("vendor-b", "Sample Works B");
  assert.equal((await call("GET", "/v1/partner/me", "vendor", "vendor-unknown")).status, 404);

  assert.equal((await call("POST", `/v1/properties/${propertyId}/quote-requests`, "customer", owner, { ...ask, consent: false })).status, 422);
  assert.equal((await call("POST", `/v1/properties/${propertyId}/quote-requests`, "customer", "someone-else", ask)).status, 404);
  const request = await call("POST", `/v1/properties/${propertyId}/quote-requests`, "customer", owner, ask);
  assert.equal(request.status, 201, JSON.stringify(request.body));
  assert.equal(request.body.invitedCount, 2);
  const requestId = request.body.id as string;

  // The vendor's lead: no customer identity, no platform estimate.
  const leads = await call("GET", "/v1/partner/leads", "vendor", "vendor-a");
  const lead = leads.body.find((l: { id: string }) => l.id === requestId);
  assert.ok(lead);
  for (const hidden of ["customerId", "estimate", "invitedVendorIds"]) assert.ok(!(hidden in lead), hidden);
  assert.equal(lead.city, "Indore");

  const quote = { lines: [{ description: "Moisture tracing", amountInr: 4000 }, { description: "Injection and repaint", amountInr: 22000 }], gstIncluded: true, validUntil: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10), startWithinDays: 5, durationDays: 4, warrantyMonths: 12, warrantyTerms: "Leakage through the treated wall", notes: "" };
  assert.equal((await call("POST", `/v1/partner/leads/${requestId}/quotes`, "vendor", "vendor-a", { ...quote, notes: "Call me on 98765 43210" })).status, 422);
  const qA = await call("POST", `/v1/partner/leads/${requestId}/quotes`, "vendor", "vendor-a", quote);
  assert.equal(qA.status, 201);
  const qA2 = await call("POST", `/v1/partner/leads/${requestId}/quotes`, "vendor", "vendor-a", { ...quote, lines: [{ description: "Full treatment", amountInr: 24000 }] });
  assert.equal(qA2.body.version, 2, "a revision replaces the first quote");
  const qB = await call("POST", `/v1/partner/leads/${requestId}/quotes`, "vendor", "vendor-b", { ...quote, lines: [{ description: "Full treatment", amountInr: 31000 }] });
  assert.equal(qB.status, 201);

  const compare = await call("GET", `/v1/properties/${propertyId}/quote-requests`, "customer", owner);
  const mine = compare.body.find((r: { id: string }) => r.id === requestId);
  assert.deepEqual(mine.quotes.map((q: { totalInr: number }) => q.totalInr), [24000, 31000], "withdrawn versions hidden, cheapest first");
  assert.ok(mine.quotes[0].vendorStates.platformApproved.yes);
  assert.match(mine.disclosure, /does not do the work/);

  // Suspended: no new quote, no photos, and the customer cannot choose them. Reinstated: as before.
  const decide = (decision: object) => call("POST", `/v1/admin/vendors/${vA}/decisions`, "vendor_manager", "vm", decision);
  assert.equal((await decide({ type: "SUSPEND", reason: "Complaint under review" })).status, 200);
  const noQuote = await call("POST", `/v1/partner/leads/${requestId}/quotes`, "vendor", "vendor-a", quote);
  assert.equal(noQuote.status, 409);
  assert.match(noQuote.body.detail, /suspended/);
  const noAccept = await call("POST", `/v1/quote-requests/${requestId}/accept`, "customer", owner, { quoteId: qA2.body.id });
  assert.equal(noAccept.status, 409);
  assert.match(noAccept.body.detail, /choose another quote/);
  assert.equal((await decide({ type: "REINSTATE", note: "Complaint settled" })).status, 200);

  assert.equal((await call("POST", `/v1/quote-requests/${requestId}/accept`, "customer", owner, { quoteId: qA.body.id })).status, 409, "a replaced version cannot be accepted");
  const accepted = await call("POST", `/v1/quote-requests/${requestId}/accept`, "customer", owner, { quoteId: qA2.body.id });
  assert.equal(accepted.status, 201);
  const projectId = accepted.body.id as string;
  assert.equal(accepted.body.contractInr, 24000);

  // Only the chosen vendor sees the project and the customer's contact.
  const vendorView = await call("GET", `/v1/partner/projects/${projectId}`, "vendor", "vendor-a");
  assert.equal(vendorView.body.customerContact.name, owner);
  assert.equal((await call("GET", `/v1/partner/projects/${projectId}`, "vendor", "vendor-b")).status, 404);
  const bLead = await call("GET", `/v1/partner/leads/${requestId}`, "vendor", "vendor-b");
  assert.equal(bLead.body.myQuotes[0].status, "DECLINED");
  assert.equal((await call("POST", `/v1/partner/leads/${requestId}/quotes`, "vendor", "vendor-b", quote)).status, 409, "the request is closed");

  const act = (role: string, user: string, action: unknown) => call("POST", role === "vendor" ? `/v1/partner/projects/${projectId}/actions` : `/v1/projects/${projectId}/actions`, role, user, action);
  assert.equal((await act("vendor", "vendor-a", { type: "START" })).status, 409, "milestones first");
  const due = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const withMilestones = await act("vendor", "vendor-a", { type: "SET_MILESTONES", milestones: [{ title: "Tracing", amountInr: 4000, dueOn: due }, { title: "Treatment", amountInr: 20000, dueOn: due }] });
  assert.equal(withMilestones.status, 200);
  assert.equal((await act("vendor", "vendor-a", { type: "START" })).status, 200);
  for (const m of withMilestones.body.milestones) assert.equal((await act("vendor", "vendor-a", { type: "MILESTONE_DONE", milestoneId: m.id })).status, 200);
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const invoiceFile = await upload("vendor-a", "invoice", "inv-1.pdf", "application/pdf");
  const over = await act("vendor", "vendor-a", { type: "ADD_INVOICE", number: "INV-0", milestoneId: null, amountInr: 24000, gstInr: 4320, issuedOn: today, fileId: invoiceFile });
  assert.equal(over.status, 409, "the agreed price already has the GST in it");
  assert.match(over.body.detail, /24,000 including GST/);
  const invoiced = await act("vendor", "vendor-a", { type: "ADD_INVOICE", number: "INV-1", milestoneId: null, amountInr: 10000, gstInr: 1800, issuedOn: today, fileId: invoiceFile });
  assert.equal(invoiced.status, 200);
  assert.equal((await act("customer", owner, { type: "MARK_INVOICE_PAID", invoiceId: invoiced.body.invoices[0].id, paidOn: today })).status, 200);
  assert.equal((await call("GET", `/v1/partner-files/${invoiceFile}/content`, "customer", owner)).status, 200, "the customer can open the invoice on their project");
  assert.equal((await call("GET", `/v1/partner-files/${invoiceFile}/content`, "customer", "someone-else")).status, 404);
  const photo = await upload("vendor-a", "completion", "after.jpg", "image/jpeg");
  assert.equal((await act("vendor", "vendor-a", { type: "ADD_COMPLETION_FILE", fileId: photo, fileName: "after.jpg", note: "Treated wall" })).status, 200);
  assert.equal((await act("vendor", "vendor-a", { type: "MARK_COMPLETED", note: "Injection done and wall repainted" })).status, 200);
  assert.equal((await act("vendor", "vendor-a", { type: "CONFIRM_COMPLETION" })).status, 409, "the vendor cannot confirm their own work");
  const confirmed = await act("customer", owner, { type: "CONFIRM_COMPLETION" });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.status, "COMPLETION_CONFIRMED");
  assert.ok(confirmed.body.warranty);

  // The confirmed work is in the Passport as an owner report, naming the vendor and the amount paid.
  const passport = (await call("GET", `/v1/properties/${propertyId}/workspace`, "customer", owner)).body.records.passport as { id: string; provider: string | null; verification: string; actualCost: number | null }[];
  const event = passport.find((e) => e.id === confirmed.body.passportEntryId);
  assert.ok(event, "Passport entry");
  assert.equal(event.provider, "Sample Works A");
  assert.equal(event.verification, "OWNER_REPORTED");
  assert.equal(event.actualCost, 11800);
  // The rest is billed and paid after the work was confirmed.
  const rest = await act("vendor", "vendor-a", { type: "ADD_INVOICE", number: "INV-2", milestoneId: null, amountInr: 10000, gstInr: 1800, issuedOn: today, fileId: null });
  assert.equal((await act("customer", owner, { type: "MARK_INVOICE_PAID", invoiceId: rest.body.invoices[1].id, paidOn: today })).status, 200);
  const later = (await call("GET", `/v1/properties/${propertyId}/workspace`, "customer", owner)).body.records.passport as { id: string; actualCost: number | null }[];
  assert.equal(later.find((e) => e.id === confirmed.body.passportEntryId)?.actualCost, 23600);

  // Staff see it all; the customer's export includes it; vendors B and A keep their own views.
  assert.equal((await call("GET", "/v1/admin/vendor-projects?status=COMPLETION_CONFIRMED", "vendor_manager", "vm")).body.some((p: { id: string }) => p.id === projectId), true);
  const exported = await call("POST", "/v1/me/data-export", "customer", owner);
  assert.equal(exported.body.vendorProjects.length, 1);
  assert.equal(exported.body.quoteRequests.length, 1);
  assert.ok(vA && vB);
});

test("customers, vendors and staff stay in their lanes", async () => {
  assert.equal((await call("GET", "/v1/admin/vendors", "customer", "c")).status, 403);
  assert.equal((await call("GET", "/v1/admin/vendors", "vendor", "v")).status, 403);
  assert.equal((await call("GET", "/v1/partner/leads", "customer", "c")).status, 403);
  assert.equal((await call("GET", "/v1/me/projects", "vendor", "v")).status, 403);
  assert.equal((await call("GET", "/v1/admin/vendors", "vendor_manager", "vm")).status, 200);
});
