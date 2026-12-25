import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { buildWorkspace } from "../src/modules/customer/customer-module.ts";
import { createApp, memoryStores } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { emptyDraft, type ReportDraft } from "../src/domain/report.ts";
import type { HealthReport } from "../src/domain/property.ts";
import type { OpsJob } from "../src/domain/operations.ts";
import { reportDocument } from "../src/domain/report-document.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import type { MemoryOutbox } from "../src/platform/store.ts";

/** Correcting an approved report (audit ISS-021): anyone concerned reports, QA decides, the old version stays. */

process.env.NODE_ENV = "test";
process.env.RATE_LIMITS = "off";
const config = loadConfig();
const stores = memoryStores();
let server: Server, base = "", property = "", job = "", n = 0;
before(async () => {
  server = createApp(config, stores, createIntegrations(config)).app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

type Correction = { id: string; status: string; note: string | null; wrong: string; suggestion: string; jobId: string };
type Report = { report: ReportDraft };
async function call<T = Correction>(method: string, path: string, role: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": `u-${role}`, "x-actor-name": role, "idempotency-key": randomUUID(), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, body: (await res.json()) as T, etag: res.headers.get("etag") ?? "" };
}
const events = () => (stores.outbox as MemoryOutbox).events.map((e) => e.event).filter((e) => e.aggregateId === job).map((e) => e.eventType);

/** A report as QA approves it. */
const ready = (d: ReportDraft): ReportDraft => ({
  ...d, inspectedOn: "2026-12-20", decisionSignal: "Proceed after repair", summary: "One area of damp was seen.", nextSteps: "Ask a contractor.", basis: "Visual inspection on one day.",
  systems: d.systems.map((s) => ({ ...s, coverage: "ASSESSED" as const, note: "" })),
});
beforeEach(async () => {
  job = `JOB-C${++n}`;
  property = `PI-C${n}`;
  await stores.properties.save(property, { id: property, title: "Flat", location: "Indore", type: "Apartment", createdBy: "u-customer", source: "x", sourceMode: "address" } as never, 0);
  const draft = ready(emptyDraft(job, property, "Flat", "Indore", "qa"));
  await stores.reports.save(job, { current: draft, versions: [{ version: 1, savedAt: draft.updatedAt, savedBy: "qa", snapshot: draft }] }, 0);
  await stores.opsJobs.save(job, { id: job, propertyId: property, propertyTitle: "Flat", city: "Indore", customerId: "u-customer", customerName: "Asha", status: "APPROVED", payment: "PAID", requestedAt: "2026-12-10", inspectorId: "I", qa: [], audit: [] } as unknown as OpsJob, 0);
});
const deliver = () => call("POST", `/v1/ops/jobs/${job}/actions`, "operations", { type: "DELIVER" });
const input = { about: "SUMMARY", wrong: "The kitchen is damp as well.", suggestion: "Mention the kitchen in the summary." };
const asCustomer = (body: unknown = input) => call("POST", `/v1/properties/${property}/report/corrections`, "customer", body);
const decide = (id: string, decision: string, note = "", role = "qa") => call("POST", `/v1/admin/reports/${job}/corrections/${id}/decision`, role, { decision, note });
async function edit(summary: string) {
  const { body, etag } = await call<Report>("GET", `/v1/admin/reports/${job}`, "qa");
  const { inspectedOn, decisionSignal, nextSteps, basis, systems, findings } = body.report;
  return call<Report>("PUT", `/v1/admin/reports/${job}`, "qa", { inspectedOn, decisionSignal, summary, nextSteps, basis, systems, findings }, { "if-match": etag });
}
const publish = (note = "The kitchen is now mentioned.", role = "qa") => call("POST", `/v1/admin/reports/${job}/corrected`, role, { note });
const shown = async () => (await call<{ report: HealthReport }>("GET", `/v1/properties/${property}/workspace`, "customer")).body.report;

test("a mistake the customer reports is corrected; until then they see the approved report", async () => {
  assert.equal((await deliver()).status, 200);
  assert.equal((await edit("quietly changed")).status, 409, "no way around the request");
  const c = await asCustomer();
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.ok(!JSON.stringify(c.body).includes("u-customer"));
  assert.equal((await decide(c.body.id, "ACCEPTED", "", "platform_admin")).status, 403, "the admin watches; QA decides");
  assert.equal((await decide(c.body.id, "ACCEPTED", "", "operations")).status, 403);
  const waiting = await call<Correction[]>("GET", "/v1/admin/report-corrections?state=waiting", "platform_admin");
  assert.deepEqual(waiting.body.filter((x) => x.jobId === job).map((x) => [x.wrong, x.suggestion, x.status]), [[input.wrong, input.suggestion, "OPEN"]]);

  assert.equal((await decide(c.body.id, "ACCEPTED")).status, 200);
  assert.equal((await publish()).status, 422, "nothing is changed yet");
  assert.equal((await edit("")).status, 200);
  assert.equal((await publish()).status, 422, "the usual checks still count");
  assert.equal((await edit("Two areas of damp were seen, one in the kitchen.")).status, 200);
  assert.equal((await shown()).whatWeKnow, "One area of damp was seen.");
  assert.equal((await publish("x")).status, 422, "the customer must be told what changed");
  assert.equal((await publish(undefined, "platform_admin")).status, 403);
  const issued = (await shown()).issuedAt;
  assert.equal((await publish()).status, 200);

  const now = await shown();
  assert.equal(now.whatWeKnow, "Two areas of damp were seen, one in the kitchen.");
  assert.deepEqual([now.issuedAt, now.corrections?.map((x) => x.text)], [issued, ["The kitchen is now mentioned."]]);
  const workspace = (await stores.workspaces.get(property))!.data;
  assert.ok(reportDocument(workspace, "2026-12-25").blocks.some((b) => b.kind === "notice" && b.text.includes("The kitchen is now mentioned.")), "also in the PDF");
  assert.equal((await call<{ snapshot: ReportDraft }>("GET", `/v1/admin/reports/${job}/versions/1`, "qa")).body.snapshot.summary, "One area of damp was seen.", "the old version is kept");
  assert.equal((await call<Correction[]>("GET", `/v1/properties/${property}/report/corrections`, "customer")).body[0]?.status, "PUBLISHED");
  assert.equal(events().filter((e) => e === "ReportCorrected").length, 1, "the customer is told once");
  assert.equal((await publish()).status, 409);
  assert.equal((await edit("again")).status, 409, "locked again");
});

test("QA must say why a mistake is rejected; the customer reads it and the report stays as it was", async () => {
  await deliver();
  const { id } = (await asCustomer()).body;
  assert.equal((await decide(id, "REJECTED", "no")).status, 422);
  assert.equal((await decide(id, "REJECTED", "The kitchen was measured and is dry.")).status, 200);
  const [mine] = (await call<Correction[]>("GET", `/v1/properties/${property}/report/corrections`, "customer")).body;
  assert.ok(mine);
  assert.deepEqual([mine.status, mine.note, "decidedBy" in mine], ["REJECTED", "The kitchen was measured and is dry.", false]);
  assert.equal((await shown()).corrections, undefined);
  assert.equal(events().filter((e) => e === "ReportCorrectionDeclined").length, 1);
  assert.equal((await decide(id, "ACCEPTED")).status, 409);
});

test("found by staff before delivery: the report waits, and the customer gets the corrected one as the first", async () => {
  const c = await call("POST", `/v1/admin/reports/${job}/corrections`, "operations", input);
  assert.equal(c.status, 201);
  assert.equal((await deliver()).status, 422);
  await decide(c.body.id, "ACCEPTED");
  await edit("Two areas of damp were seen.");
  assert.equal((await deliver()).status, 422);
  assert.equal((await publish()).status, 200);
  assert.equal((await deliver()).status, 200);
  const now = await shown();
  assert.deepEqual([now.whatWeKnow, now.corrections], ["Two areas of damp were seen.", undefined]);
  assert.ok(!events().includes("ReportCorrected"), "no message about a report nobody has seen");
});

test("an accepted request can still be rejected: the copy goes, and version numbers are never used twice", async () => {
  await deliver();
  const first = (await asCustomer()).body.id;
  await decide(first, "ACCEPTED");
  await edit("A wrong turn.");
  await decide(first, "REJECTED", "On second look the report is right.");
  assert.equal((await stores.reports.get(job))!.data.revision, undefined);
  const second = (await asCustomer()).body.id;
  await decide(second, "ACCEPTED");
  assert.equal((await edit("Better.")).body.report.version, 3);
});

test("limits: other people's reports, incomplete requests, reports not approved or replaced by a newer one", async () => {
  await deliver();
  assert.equal((await call("POST", `/v1/properties/${property}/report/corrections`, "customer", input, { "x-actor-id": "someone-else" })).status, 404);
  assert.equal((await asCustomer({ ...input, about: "F-unknown" })).status, 422);
  assert.equal((await asCustomer({ ...input, wrong: "bad" })).status, 422);
  for (let i = 0; i < 10; i++) assert.equal((await asCustomer()).status, 201);
  assert.equal((await asCustomer()).status, 422, "ten may wait");
  const newer = { ...(await stores.opsJobs.get(job))!.data, id: "JOB-NEWER" };
  const record = (await stores.reports.get(job))!.data;
  await stores.workspaces.save(property, await buildWorkspace(stores, newer, { ...record, current: { ...record.current, jobId: newer.id } }), 1);
  assert.equal((await call("POST", `/v1/admin/reports/${job}/corrections`, "qa", input)).status, 409);
  const o = (await stores.opsJobs.get(job))!;
  await stores.opsJobs.save(job, { ...o.data, status: "QA_REVIEW" }, o.version);
  assert.equal((await call("POST", `/v1/admin/reports/${job}/corrections`, "qa", input)).status, 409);
});
