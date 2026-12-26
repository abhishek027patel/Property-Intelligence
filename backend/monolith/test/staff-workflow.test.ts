// The steps between QA and the inspector, and the staff job list with many bookings.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { buildWorkspace } from "../src/modules/customer/customer-module.ts";
import { createApp, memoryStores } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { reportProblems } from "../src/domain/report.ts";
import type { OpsJob } from "../src/domain/operations.ts";
import { createIntegrations } from "../src/platform/integrations.ts";

process.env.NODE_ENV = "test";
const config = {
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header", oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: false, llm: { provider: null, apiKey: null, model: null, baseUrl: null }, objectStorage: { provider: "none" }, eventBroker: { brokers: null },
  paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null }, customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
} as unknown as Config;

const stores = memoryStores();
let server: Server, base = "";
before(async () => {
  server = createApp(config, stores, createIntegrations(config)).app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, role: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": role === "inspector" ? "INS-01" : role, "idempotency-key": randomUUID(), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const job = (id: string, patch: Partial<OpsJob> = {}): OpsJob => ({
  id, propertyId: "PI-IND-2026-000001", propertyTitle: "2 BHK Apartment", city: "Indore", customerName: "Test Buyer", product: "Inspection + Report", priceInr: 8999, payment: "PAID", status: "REQUESTED",
  requestedAt: day(-1), scheduledAt: null, inspectorId: null, customerNotes: "", internalNotes: "", qa: [], audit: [], ...patch,
});

test("QA sends an inspection back, the inspector corrects it, and the corrected report is approved", async () => {
  const id = "JOB-1";
  await stores.opsJobs.save(id, job(id, { status: "IN_PROGRESS", inspectorId: "INS-01", scheduledAt: day(0) }), 0);
  await stores.inspectors.save("INS-01", { id: "INS-01", name: "Inspector", cities: ["Indore"], qualifications: [], active: true, userId: null, unavailable: [], dailyCapacity: 2 }, 0);
  await stores.checklists.save("CL-1", { id: "CL-1", family: "RES", version: 1, title: "Short", status: "PUBLISHED", items: [{ id: "PLB-01", category: "Plumbing", label: "Wet areas", guidance: "" }, { id: "STR-01", category: "Structure", label: "Walls", guidance: "" }], createdBy: "a", submittedAt: null, approvedBy: "b", publishedAt: day(-9), changeNote: "" } as never, 0);
  await stores.inspectionJobs.save(id, { id, propertyId: "PI-IND-2026-000001", propertyTitle: "2 BHK Apartment", address: "Test", scheduledAt: day(0), accessContact: "", customerNotes: "", checklistId: "CL-1" }, 0);

  const item = (patch: object = {}) => ({ coverage: "ASSESSED", coverageReason: "", severity: null, observation: "", photoEvidenceIds: [], measurement: "", noEvidenceReason: "", ...patch });
  const damp = item({ severity: "MEDIUM", observation: "Damp under the sink", photoEvidenceIds: ["EV-ok", "EV-ok"] });
  const draft = (results: object) => ({ jobId: id, checkedInAt: day(0), results, rooms: [], submittedAt: null, updatedAt: new Date().toISOString() });
  /** As the apps do: each save says which server copy it was made from. */
  const save = async (results: object) => {
    const had = (await stores.drafts.get(id))?.data.updatedAt;
    return call("PUT", `${at}/draft`, "inspector", draft(results), had ? { "if-match": `"${had}"` } : {});
  };
  const at = `/v1/inspector/jobs/${id}`;
  // Photos count only when they are stored files of this job and this checklist item.
  const file = (evidenceId: string, patch: object) => stores.evidence.save(evidenceId, { id: evidenceId, jobId: id, checklistItemId: "PLB-01", status: "STORED", ...patch } as never, 0);
  await file("EV-ok", {});
  await file("EV-waiting", { status: "UPLOAD_PENDING" });
  await file("EV-other-job", { jobId: "JOB-9" });
  await file("EV-other-item", { checklistItemId: "STR-01" });
  for (const bad of ["EV-invented", "EV-waiting", "EV-other-job", "EV-other-item"]) {
    assert.equal((await save({ "PLB-01": item({ severity: "MEDIUM", observation: "Damp", photoEvidenceIds: ["EV-ok", bad] }), "STR-01": item() })).status, 200);
    const no = await call("POST", `${at}/submit`, "inspector");
    assert.equal(no.status, 422, bad);
    assert.match(no.body.errors[0].message, /Wet areas: a photo is not on the server/);
  }
  assert.equal((await save({ "PLB-01": damp, "STR-01": item() })).status, 200);
  assert.equal((await call("POST", `${at}/submit`, "inspector")).status, 200);
  assert.equal((await save({ "PLB-01": damp })).status, 409, "closed while QA has it");
  assert.ok((await call("GET", `${at}/draft`, "inspector")).body.submittedAt);

  const act = (action: object) => call("POST", `/v1/ops/jobs/${id}/actions`, "qa", action);
  assert.equal((await stores.opsJobs.get(id))?.data.qa[0]?.evidenceCount, 1, "the same photo twice is one photo");
  await act({ type: "BEGIN_QA" });
  const report = await call("POST", `/v1/admin/reports/${id}`, "qa");
  assert.equal(report.status, 201);
  await act({ type: "SET_QA", findingId: "F-PLB-01", decision: "CHANGES_REQUESTED", note: "Which sink?" });
  assert.equal((await act({ type: "RETURN_TO_INSPECTOR", reason: "Please be specific" })).status, 200);

  const open = (await call("GET", `${at}/draft`, "inspector")).body;
  assert.equal(open.submittedAt, null, "open again");
  assert.equal(open.returned.reason, "Please be specific");
  assert.equal(open.returned.changes[0].note, "Which sink?");
  assert.equal((await call("GET", "/v1/inspector/jobs", "inspector")).body[0].returned.reason, "Please be specific");

  // Another device that never had this copy cannot put its own over it, however new it is.
  const other = { ...draft({}), checkedInAt: null, updatedAt: day(1) };
  assert.equal((await call("PUT", `${at}/draft`, "inspector", other)).status, 409);
  assert.equal((await call("PUT", `${at}/draft`, "inspector", other, { "if-match": `"${day(-2)}"` })).status, 409);
  assert.equal(Object.keys((await call("GET", `${at}/draft`, "inspector")).body.results).length, 2, "nothing was lost");
  const crack = item({ severity: "HIGH", observation: "Crack above the window", noEvidenceReason: "Too dark for a photo" });
  assert.equal((await save({ "PLB-01": item({ coverage: "NOT_ACCESSIBLE", coverageReason: "Locked bathroom" }), "STR-01": crack })).status, 200);
  const again = await call("POST", `${at}/submit`, "inspector");
  assert.equal(again.status, 200);
  assert.equal(again.body.returned, null);
  assert.deepEqual(again.body.qa.map((q: { findingId: string }) => q.findingId), ["F-STR-01"]);
  assert.equal((await call("POST", `${at}/submit`, "inspector")).status, 409, "closed again");

  // The report was written before the correction: QA must see that, and cannot approve it as it is.
  const stale = await call("GET", `/v1/admin/reports/${id}`, "qa");
  assert.deepEqual(stale.body.correction.added.map((f: { id: string }) => f.id), ["F-STR-01"]);
  assert.deepEqual(stale.body.correction.removed.map((f: { id: string }) => f.id), ["F-PLB-01"]);
  await act({ type: "BEGIN_QA" });
  await act({ type: "SET_QA", findingId: "F-STR-01", decision: "APPROVED", note: "" });
  const refused = await act({ type: "APPROVE" });
  assert.equal(refused.status, 422);
  assert.match(refused.body.errors[0].message, /corrected after this report/);

  const r = stale.body.report;
  const fixed = {
    inspectedOn: "2026-12-20", decisionSignal: "Check the crack before you commit", summary: "A crack above the window needs a structural engineer.", nextSteps: "Ask an engineer to look.", basis: r.basis,
    systems: r.systems.map((s: { system: string }) => ({ ...s, coverage: "LIMITED", note: "Seen from inside only." })),
    findings: stale.body.correction.added.map((f: object) => ({ ...f, location: "Living room", confidenceBasis: "Seen on site", needsQuote: true, recommendation: "Ask an engineer to look." })),
  };
  // Not assessed is not passed: the report cannot say the locked bathroom was seen.
  assert.equal(stale.body.inspected.find((s: { system: string }) => s.system === "Plumbing").coverage, "NOT_ACCESSIBLE");
  const passed = { ...fixed, systems: fixed.systems.map((s: { system: string }) => (s.system === "Plumbing" ? { ...s, coverage: "ASSESSED", note: "" } : s)) };
  const early = await call("PUT", `/v1/admin/reports/${id}`, "qa", passed, { "if-match": stale.headers.get("etag") ?? "" });
  const no = await act({ type: "APPROVE" });
  assert.equal(no.status, 422);
  assert.match(no.body.errors[0].message, /Plumbing: the inspector recorded "Not accessible" \(Wet areas: Locked bathroom\)/);
  const saved = await call("PUT", `/v1/admin/reports/${id}`, "qa", { ...fixed, systems: fixed.systems.map((s: { system: string }) => (s.system === "Plumbing" ? { ...s, coverage: "NOT_ACCESSIBLE" } : s)) }, { "if-match": early.headers.get("etag") ?? "" });
  assert.equal(saved.status, 200);
  assert.deepEqual(reportProblems(saved.body.report), []);
  assert.equal((await call("GET", `/v1/admin/reports/${id}`, "qa")).body.correction, null);
  assert.equal((await act({ type: "APPROVE" })).status, 200);

  // EV-ok was taken off the checklist when the inspector corrected it: the customer never sees it.
  const got = await stores.opsJobs.get(id), report2 = await stores.reports.get(id);
  await stores.properties.save(got!.data.propertyId, { id: got!.data.propertyId, title: "2 BHK Apartment", location: "Indore", type: "Apartment" } as never, 0);
  const published = async () => (await buildWorkspace(stores, got!.data, report2!.data)).records.evidence.map((e) => e.id);
  assert.deepEqual(await published(), []);
  const d = await stores.drafts.get(id);
  await stores.drafts.save(id, { ...d!.data, results: { ...d!.data.results, "PLB-01": { ...d!.data.results["PLB-01"]!, photoEvidenceIds: ["EV-ok"] } } }, d!.version);
  assert.deepEqual(await published(), ["EV-ok"]);
});

test("staff see every open job however many there are, and any job by its number", async () => {
  for (let i = 0; i < 1_250; i++) {
    const old = i < 1_100;
    await stores.opsJobs.save(`JOB-${10_000 + i}`, job(`JOB-${10_000 + i}`, old ? { status: "DELIVERED", requestedAt: day(-200) } : {}), 0);
  }
  await stores.opsJobs.save("JOB-90001", job("JOB-90001", { status: "CANCELLED", payment: "REFUND_PENDING", requestedAt: day(-300) }), 0);
  await stores.opsJobs.save("JOB-90002", job("JOB-90002", { status: "DELIVERED", requestedAt: day(-20) }), 0);
  const list = (await call("GET", "/v1/ops/jobs?view=current", "operations")).body as OpsJob[];
  assert.equal(list.filter((j) => j.status === "REQUESTED").length, 150);
  assert.ok(list.some((j) => j.id === "JOB-90001"), "an old refund that is still to be paid");
  assert.ok(list.some((j) => j.id === "JOB-90002"), "finished recently");
  assert.ok(!list.some((j) => j.id === "JOB-10000"), "finished long ago");
  assert.equal((await call("GET", "/v1/ops/jobs/JOB-10000", "operations")).status, 200);
  assert.equal((await call("GET", "/v1/ops/jobs?view=current", "customer")).status, 403);
});
