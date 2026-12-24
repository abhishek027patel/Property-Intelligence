// Money and delivery when a save fails half way, and payments that arrive late or twice.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp, memoryStores } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { emptyDraft } from "../src/domain/report.ts";
import type { OpsJob } from "../src/domain/operations.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import { RazorpayGateway } from "../src/platform/razorpay.ts";

process.env.NODE_ENV = "test";
const config = {
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header", oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: false, llm: { provider: null, apiKey: null, model: null, baseUrl: null }, objectStorage: { provider: "none" }, eventBroker: { brokers: null },
  paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null }, customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
} as unknown as Config;
const stores = memoryStores();
const provider: string[] = [];
const gateway = new RazorpayGateway({ keyId: "k", keySecret: "s", webhookSecret: "wh", fetch: async (url) => { provider.push(String(url)); return new Response("{}"); } });
let server: Server, base = "", n = 0, id = "";
before(async () => {
  server = createApp(config, stores, { ...createIntegrations(config), payments: gateway }).app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await stores.inspectors.save("INS-01", { id: "INS-01", name: "I", cities: ["Indore"], qualifications: [], active: true, userId: null, unavailable: [], dailyCapacity: 9 }, 0);
});
after(() => server.close());
const make = async (patch: Partial<OpsJob> = {}) => {
  id = `JOB-${++n}`;
  await stores.opsJobs.save(id, { id, propertyId: `PI-${n}`, propertyTitle: "2 BHK", city: "Indore", customerName: "Test", product: "Inspection + Report", priceInr: 8999, payment: "PENDING", status: "REQUESTED", requestedAt: new Date().toISOString(), scheduledAt: null, inspectorId: null, customerNotes: "", internalNotes: "", qa: [], audit: [], paymentLink: { id: "plink_1", url: "u", expiresAt: null }, ...patch }, 0);
};
beforeEach(() => make());

async function call(method: string, path: string, role: string, body?: unknown) {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": role === "inspector" ? "INS-01" : role, "idempotency-key": randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function webhook(paymentId: string, amountInr = 8999, link = "plink_1") {
  const body = JSON.stringify({ event: "payment_link.paid", payload: { payment_link: { entity: { id: link, reference_id: id, amount_paid: amountInr * 100 } }, payment: { entity: { id: paymentId, method: "upi" } } } });
  const res = await fetch(`${base}/v1/payments/webhooks/razorpay`, { method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": createHmac("sha256", "wh").update(body).digest("hex") }, body });
  return { status: res.status, body: await res.json() as { status: string } };
}
const pay = (amountInr: number, reference: string, kind = "PAYMENT", note = "") => call("POST", "/v1/admin/payments", "operations", { jobId: id, kind, amountInr, method: "UPI", reference, note });
const act = (role: string, action: object) => call("POST", `/v1/ops/jobs/${id}/actions`, role, action);
const job = async () => (await stores.opsJobs.get(id))!.data;
const records = async () => (await stores.payments.find({ jobId: id })).map((r) => r.data);
/** The next save of this store fails, as when a database is briefly away. */
function failOnce(store: { save: (...a: never[]) => Promise<unknown> }) {
  const save = store.save;
  store.save = async () => { store.save = save; throw new Error("database away"); };
}

test("an online payment keeps its record whichever save fails; the provider's next call finishes it", async () => {
  for (const store of [stores.payments, stores.opsJobs]) {
    await make();
    const pid = `pay_${id}`;
    failOnce(store as never);
    assert.equal((await webhook(pid)).status, 500);
    assert.equal((await webhook(pid)).body.status, "recorded");
    assert.equal((await webhook(pid)).body.status, "already-recorded");
    assert.equal((await job()).payment, "PAID");
    assert.equal((await records()).length, 1);
  }
});

test("a manual payment is the full price, keeps its record, and closes the online link", async () => {
  assert.equal((await pay(1, "UTR-A")).status, 422);
  assert.equal((await job()).payment, "PENDING");
  failOnce(stores.opsJobs as never);
  assert.equal((await pay(8999, "UTR-A")).status, 500);
  assert.equal((await pay(8999, "UTR-B")).status, 409, "the money is already recorded under UTR-A");
  provider.length = 0;
  assert.equal((await pay(8999, "utr-a ")).status, 201);
  assert.equal((await records()).length, 1);
  assert.equal((await job()).payment, "PAID");
  assert.match(provider[0] ?? "", /payment_links\/plink_1\/cancel$/);
  assert.equal((await pay(8999, "UTR-A")).status, 409);
});

test("cancelling closes the link; a payment that still arrives is due back, and is refunded once", async () => {
  provider.length = 0;
  assert.equal((await act("operations", { type: "CANCEL", reason: "Changed plans" })).status, 200);
  assert.equal(provider.length, 1);
  assert.equal((await pay(8999, "UTR-C")).status, 409, "staff do not take money for a cancelled booking");
  await webhook("pay_late");
  assert.equal((await job()).payment, "REFUND_PENDING");
  assert.equal((await job()).status, "CANCELLED");
  assert.equal((await pay(5000, "RF-1", "REFUND")).status, 422, "less needs a reason");
  assert.equal((await pay(8999, "RF-1", "REFUND")).status, 201);
  assert.equal((await job()).payment, "REFUNDED");
});

test("a customer who pays twice is flagged until the extra money goes back; the booking stays paid", async () => {
  await webhook("pay_1");
  assert.equal((await webhook("pay_2", 8999, "plink_old")).body.status, "needs-review");
  assert.equal((await webhook("pay_2", 8999, "plink_old")).body.status, "already-recorded");
  assert.equal((await job()).paymentReview?.amountInr, 8999);
  const recon = async () => ((await call("GET", "/v1/admin/payments/reconciliation", "operations")).body as { jobId: string; matches: boolean }[]).find((r) => r.jobId === id)!;
  assert.equal((await recon()).matches, false);
  assert.equal((await pay(8999, "RF-2", "REFUND")).status, 201);
  assert.equal((await job()).payment, "PAID");
  assert.equal((await job()).paymentReview, null);
  assert.equal((await recon()).matches, true);
});

test("too little online leaves the booking unpaid and shows it; the rest settles it", async () => {
  assert.equal((await webhook("pay_s", 1000)).body.status, "needs-review");
  assert.equal((await job()).payment, "PENDING");
  assert.equal((await pay(7999, "UTR-REST")).status, 201);
  assert.equal((await job()).payment, "PAID");
  assert.equal((await job()).paymentReview, null);
});

test("delivery and scheduling can be tried again when a save fails", async () => {
  await make({ payment: "PAID" });
  const at = new Date(Date.now() + 86_400_000).toISOString();
  const schedule = () => act("operations", { type: "SCHEDULE", inspectorId: "INS-01", scheduledAt: at });
  failOnce(stores.inspectionJobs as never);
  assert.equal((await schedule()).status, 500);
  assert.equal((await job()).status, "REQUESTED");
  assert.equal((await schedule()).status, 200);
  assert.ok(await stores.inspectionJobs.get(id));

  for (const store of [stores.workspaces, stores.opsJobs]) {
    await make({ payment: "PAID", status: "APPROVED", customerId: "customer" });
    const property = `PI-${n}`;
    await stores.properties.save(property, { id: property, title: "2 BHK", location: "Indore", type: "Apartment", source: `Flat ${n}`, sourceMode: "address", createdBy: "customer", createdAt: at } as never, 0);
    const d = emptyDraft(id, property, "2 BHK", "Indore", "qa");
    await stores.reports.save(id, { current: d, versions: [] } as never, 0);
    failOnce(store as never);
    assert.equal((await act("operations", { type: "DELIVER" })).status, 500);
    assert.equal((await job()).status, "APPROVED", "the customer is not told yet");
    assert.equal((await act("operations", { type: "DELIVER" })).status, 200);
    assert.equal((await call("GET", `/v1/properties/${property}/workspace`, "customer")).status, 200);
    assert.equal((await act("operations", { type: "DELIVER" })).status, 409);
  }
  await make({ payment: "PAID", status: "QA_REVIEW" });
  assert.equal((await act("operations", { type: "DELIVER" })).status, 409);
  assert.equal(await stores.workspaces.get(`PI-${n}`), null, "nothing is published before approval");
});

test("an inspection whose submission fails half way can be submitted again, always with something for QA", async () => {
  for (const store of [stores.drafts, stores.opsJobs]) {
    await make({ payment: "PAID", status: "IN_PROGRESS", inspectorId: "INS-01" });
    const now = new Date().toISOString();
    await stores.checklists.save(`CL-${n}`, { id: `CL-${n}`, status: "PUBLISHED", items: [{ id: "STR-01", category: "Structure", label: "Walls", guidance: "" }] } as never, 0);
    await stores.inspectionJobs.save(id, { id, propertyId: `PI-${n}`, propertyTitle: "", address: "", scheduledAt: now, accessContact: "", customerNotes: "", checklistId: `CL-${n}` }, 0);
    const result = { coverage: "ASSESSED", coverageReason: "", severity: null, observation: "", photoEvidenceIds: [], measurement: "", noEvidenceReason: "" };
    assert.equal((await call("PUT", `/v1/inspector/jobs/${id}/draft`, "inspector", { jobId: id, checkedInAt: now, results: { "STR-01": result }, rooms: [], submittedAt: null, updatedAt: now })).status, 200);
    failOnce(store as never);
    assert.equal((await call("POST", `/v1/inspector/jobs/${id}/submit`, "inspector")).status, 500);
    assert.equal((await job()).status, "IN_PROGRESS");
    assert.equal((await call("POST", `/v1/inspector/jobs/${id}/submit`, "inspector")).status, 200);
    assert.equal((await job()).status, "SUBMITTED");
    assert.equal((await job()).qa.length, 1);
    assert.equal((await call("POST", `/v1/inspector/jobs/${id}/submit`, "inspector")).status, 409);
  }
});
