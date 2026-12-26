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
import { createIntegrations, type LogNotifier } from "../src/platform/integrations.ts";
import type { AggregateStore } from "../src/platform/store.ts";
import type { OutboxRelay } from "../src/platform/outbox-relay.ts";
import { OidcVerifier } from "../src/modules/identity/oidc.ts";
import { fakeIssuer } from "./helpers/fake-issuer.ts";
import { RazorpayGateway } from "../src/platform/razorpay.ts";
import { createHmac } from "node:crypto";

process.env.NODE_ENV = "test";

const config: Config = {
  port: 0,
  storage: "memory",
  databaseUrl: null,
  authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: ["http://localhost:3002"],
  seedSampleData: true,
  llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-objects-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null },
  paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
};

let server: Server;
let base = "";
let relay: OutboxRelay;
const stores = memoryStores();
const integrations = createIntegrations(config);

before(async () => {
  await seedSampleData(stores);
  const built = createApp(config, stores, integrations);
  relay = built.relay;
  server = built.app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

type Role = "customer" | "inspector" | "operations" | "qa" | "inspector_lead" | "security_admin" | "platform_admin";

async function call(method: string, path: string, role: Role, body?: unknown, key: string = randomUUID(), extra: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": `test-${role}`, "idempotency-key": key, ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

test("health check", async () => {
  const res = await fetch(`${base}/healthz`);
  assert.equal(res.status, 200);
  assert.ok(res.headers.get("x-correlation-id"));
});

test("every response carries security headers; only the public site settings may be cached", async () => {
  const health = await fetch(`${base}/healthz`);
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.equal(health.headers.get("x-frame-options"), "DENY");
  assert.match(health.headers.get("content-security-policy") ?? "", /default-src 'none'/);
  assert.match(health.headers.get("strict-transport-security") ?? "", /max-age=\d+/);
  assert.equal(health.headers.get("cache-control"), "no-store");
  const missing = await call("GET", "/v1/properties/NOPE-1/workspace", "customer");
  assert.equal(missing.headers.get("x-content-type-options"), "nosniff");
});


test("workspace read model for the sample property has no numeric health score", async () => {
  const res = await call("GET", "/v1/properties/PI-IND-2026-000184/workspace", "customer");
  assert.equal(res.status, 200);
  assert.equal(res.body.property.id, "PI-IND-2026-000184");
  assert.equal(res.body.isSample, true);
  assert.equal("healthScore" in res.body.report, false);
  assert.equal(res.body.report.findings.length, 3);
});

test("browser error reports are accepted without sign-in, and junk is ignored", async () => {
  const report = { app: "figma", kind: "render", name: "TypeError", message: "x is undefined", digest: null, path: "/properties/PI-1" };
  const ok = await fetch(`${base}/v1/client-errors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(report) });
  assert.equal(ok.status, 202);
  const junk = await fetch(`${base}/v1/client-errors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: "x" }) });
  assert.equal(junk.status, 204);
  const withQuery = await fetch(`${base}/v1/client-errors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...report, path: "/a?token=1" }) });
  assert.equal(withQuery.status, 204);
});

test("staff lists page with a cursor", async () => {
  const first = await call("GET", "/v1/ops/jobs?limit=1", "operations");
  assert.equal(first.status, 200);
  assert.equal(first.body.length, 1);
  const cursor = first.headers.get("x-next-cursor");
  assert.ok(cursor, "a full page offers a next cursor");
  const second = await call("GET", `/v1/ops/jobs?limit=1&cursor=${encodeURIComponent(cursor)}`, "operations");
  assert.equal(second.status, 200);
  assert.notEqual(second.body[0]?.id, first.body[0].id);
});

test("unknown property returns a problem document", async () => {
  const res = await call("GET", "/v1/properties/PI-IND-2026-999999/workspace", "customer");
  assert.equal(res.status, 404);
  assert.equal(res.body.status, 404);
  assert.ok(res.body.correlationId);
});

test("intake validates input, creates a property and flags duplicates", async () => {
  const bad = await call("POST", "/v1/properties", "customer", { sourceMode: "url", source: "x" });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.errors.length > 0);

  const body = {
    sourceMode: "address",
    source: "Flat 12, Test Residency, Indore",
    propertyType: "Apartment",
    intent: "Considering purchase",
    city: "Indore",
    bedrooms: "2",
    consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() },
  };
  const created = await call("POST", "/v1/properties", "customer", body);
  assert.equal(created.status, 201);
  assert.match(created.body.id, /^PI-IND-\d{4}-\d{6}$/);

  const duplicate = await call("POST", "/v1/properties", "customer", body);
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.body.detail, new RegExp(created.body.id));

  // Another buyer of the same home gets a record of their own and never learns of the first one.
  const other = await call("POST", "/v1/properties", "customer", { ...body, source: body.source.toUpperCase() }, randomUUID(), { "x-actor-id": "another-buyer" });
  assert.equal(other.status, 201);
  assert.notEqual(other.body.id, created.body.id);
  assert.equal((await call("GET", `/v1/properties/${created.body.id}`, "customer", undefined, randomUUID(), { "x-actor-id": "another-buyer" })).status, 404);
  const staffView = await call("GET", `/v1/admin/properties/${created.body.id}`, "operations");
  assert.ok(staffView.body.duplicates.some((d: { id: string }) => d.id === other.body.id), "staff see the likeness");
  assert.equal((await call("POST", "/v1/properties", "operations", body)).status, 409, "staff do not add it again");
});

test("idempotency key replays the first response", async () => {
  const key = randomUUID();
  const body = {
    sourceMode: "url",
    source: "https://example.test/listing/abc",
    propertyType: "Villa",
    intent: "Preparing to sell",
    consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() },
  };
  const first = await call("POST", "/v1/properties", "customer", body, key);
  const second = await call("POST", "/v1/properties", "customer", body, key);
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal(second.body.id, first.body.id);
  assert.equal(second.headers.get("idempotent-replay"), "true");
});

test("roles are enforced", async () => {
  assert.equal((await call("GET", "/v1/ops/jobs", "customer")).status, 403);
  assert.equal((await call("GET", "/v1/ops/jobs", "operations")).status, 200);
  const res = await call("POST", "/v1/ops/jobs/JOB-2045/actions", "inspector", { type: "MARK_PAID" });
  assert.equal(res.status, 403);
});

test("workflow rules are enforced by the API", async () => {
  const early = await call("POST", "/v1/ops/jobs/JOB-2045/actions", "operations", { type: "SCHEDULE", inspectorId: "INS-01", scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
  assert.equal(early.status, 409, "cannot schedule before payment");
  assert.equal((await call("POST", "/v1/ops/jobs/JOB-2045/actions", "operations", { type: "MARK_PAID" })).status, 422, "never paid without a record");
  const { priceInr } = (await call("GET", "/v1/ops/jobs/JOB-2045", "operations")).body;
  assert.equal((await call("POST", "/v1/admin/payments", "operations", { jobId: "JOB-2045", kind: "PAYMENT", amountInr: priceInr, method: "UPI", reference: "UTR-2045" })).status, 201);
  const scheduled = await call("POST", "/v1/ops/jobs/JOB-2045/actions", "operations", { type: "SCHEDULE", inspectorId: "INS-01", scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
  assert.equal(scheduled.status, 200);
  assert.equal(scheduled.body.status, "SCHEDULED");
});

test("approval is blocked until the report passes its checks; then delivery notifies", async () => {
  const qa = (body: unknown) => call("POST", "/v1/ops/jobs/JOB-2041/actions", "qa", body);
  assert.equal((await qa({ type: "BEGIN_QA" })).status, 200);
  for (const findingId of ["F-014", "F-009", "F-021"]) {
    assert.equal((await qa({ type: "SET_QA", findingId, decision: "APPROVED", note: "" })).status, 200);
  }
  const noDraft = await qa({ type: "APPROVE" });
  assert.equal(noDraft.status, 422);
  assert.equal(noDraft.body.type.endsWith("report-not-ready"), true);

  assert.equal((await call("POST", "/v1/admin/reports/JOB-2041", "operations")).status, 403, "operations cannot author reports");
  const started = await call("POST", "/v1/admin/reports/JOB-2041", "qa");
  assert.equal(started.status, 201);
  assert.equal(started.body.report.findings.length, 3, "one finding per QA item");
  assert.ok(started.body.problems.length > 0);
  assert.equal((await qa({ type: "APPROVE" })).status, 422);

  const etag = started.headers.get("etag") ?? "";
  const r = started.body.report;
  const complete = {
    inspectedOn: "2026-01-18",
    decisionSignal: "Proceed with three conditions.",
    summary: "No structural concern was observed in the assessed areas.",
    nextSteps: "Confirm the moisture source before you commit.",
    basis: r.basis,
    systems: r.systems.map((x: { system: string }) => ({ system: x.system, coverage: x.system === "Documents" ? "LIMITED" : "ASSESSED", note: x.system === "Documents" ? "Completion certificate not provided" : "" })),
    findings: r.findings.map((f: Record<string, unknown>) => ({ ...f, location: "Bedroom", summary: "Observed.", confidenceBasis: "Photos", recommendation: "Specialist review.", estimateMin: 1000, estimateMax: 2000 })),
  };
  assert.equal((await call("PUT", "/v1/admin/reports/JOB-2041", "qa", complete)).status, 428, "If-Match required");
  const guaranteed = await call("PUT", "/v1/admin/reports/JOB-2041", "qa", { ...complete, summary: "We guarantee the structure." }, randomUUID(), { "if-match": etag });
  assert.equal(guaranteed.status, 200);
  assert.ok(guaranteed.body.problems.some((p: string) => p.includes("guarantee")));
  assert.equal((await call("PUT", "/v1/admin/reports/JOB-2041", "qa", complete, randomUUID(), { "if-match": etag })).status, 412, "stale version");
  const saved = await call("PUT", "/v1/admin/reports/JOB-2041", "qa", complete, randomUUID(), { "if-match": guaranteed.headers.get("etag") ?? "" });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.problems, []);
  assert.equal(saved.body.versions.length, 3);

  assert.equal((await call("POST", "/v1/ops/jobs/JOB-2041/actions", "operations", { type: "APPROVE" })).status, 403, "only QA approves");
  assert.equal((await qa({ type: "APPROVE" })).status, 200);
  assert.equal((await call("PUT", "/v1/admin/reports/JOB-2041", "qa", complete, randomUUID(), { "if-match": saved.headers.get("etag") ?? "" })).status, 409, "locked after approval");
  const delivered = await call("POST", "/v1/ops/jobs/JOB-2041/actions", "operations", { type: "DELIVER" });
  assert.equal(delivered.body.status, "DELIVERED");

  await relay.drain();
  const notifier = integrations.notifier as LogNotifier;
  assert.ok(!notifier.sent.some((n) => n.jobId === "JOB-2041"), "sample jobs have no contact details, so nothing is sent");
});

test("manual payments move the job and are kept as records", async () => {
  const body = { jobId: "JOB-2044", kind: "REFUND", amountInr: 100, method: "UPI", reference: "UTR123456" };
  assert.equal((await call("POST", "/v1/admin/payments", "qa", body)).status, 403);
  assert.equal((await call("POST", "/v1/admin/payments", "operations", body)).status, 409, "nothing to refund");
  const tooMuch = await call("POST", "/v1/admin/payments", "operations", { ...body, kind: "PAYMENT", jobId: "JOB-2042", amountInr: 99_999 });
  assert.equal(tooMuch.status, 409, "already paid");
  const list = await call("GET", "/v1/admin/payments", "operations");
  assert.equal(list.status, 200);
  const recon = await call("GET", "/v1/admin/payments/reconciliation", "operations");
  assert.ok(recon.body.some((r: { jobId: string }) => r.jobId === "JOB-2044"));
});

test("scheduling checks the inspector's city, leave and capacity", async () => {
  const pune = await call("POST", "/v1/ops/jobs/JOB-2044/actions", "operations", { type: "SCHEDULE", inspectorId: "INS-03", scheduledAt: "2027-03-10T10:00:00+05:30" });
  assert.equal(pune.status, 422);
  assert.match(pune.body.detail, /does not cover Indore/);

  const profile = (await call("GET", "/v1/admin/inspectors/INS-02", "operations")).body;
  assert.equal(typeof profile.workload.upcoming, "number");
  const { version, workload: _w, id: _id, ...rest } = profile;
  const update = { ...rest, unavailable: [{ from: "2027-03-10", to: "2027-03-12", reason: "Leave" }] };
  assert.equal((await call("PUT", "/v1/admin/inspectors/INS-02", "operations", update, randomUUID(), { "if-match": `"${version}"` })).status, 403, "operations cannot edit profiles");
  assert.equal((await call("PUT", "/v1/admin/inspectors/INS-02", "inspector_lead", update, randomUUID(), { "if-match": `"${version}"` })).status, 200);
  const onLeave = await call("POST", "/v1/ops/jobs/JOB-2044/actions", "operations", { type: "SCHEDULE", inspectorId: "INS-02", scheduledAt: "2027-03-11T10:00:00+05:30" });
  assert.equal(onLeave.status, 422);
  assert.match(onLeave.body.detail, /unavailable/);
  assert.equal((await call("POST", "/v1/ops/jobs/JOB-2044/actions", "operations", { type: "SCHEDULE", inspectorId: "INS-02", scheduledAt: "2027-03-15T10:00:00+05:30" })).status, 200);
});

test("inspectors only see their own jobs", async () => {
  const res = await fetch(`${base}/v1/inspector/jobs`, { headers: { "x-actor-role": "inspector", "x-actor-id": "INS-01" } });
  const jobs = (await res.json()) as { id: string }[];
  // JOB-2041 is assigned in the sample data; JOB-2045 was scheduled for INS-01 in an earlier test, which puts it in the app.
  assert.deepEqual(jobs.map((j) => j.id).sort(), ["JOB-2041", "JOB-2045"]);
  assert.ok(!jobs.some((j) => j.id === "JOB-2042"), "JOB-2042 belongs to INS-03");
  const other = await fetch(`${base}/v1/inspector/jobs/JOB-2042/checklist`, { headers: { "x-actor-role": "inspector", "x-actor-id": "INS-01" } });
  assert.equal(other.status, 404);
});

test("metrics, me and the audit log", async () => {
  const me = await call("GET", "/v1/me", "qa");
  assert.deepEqual(me.body.roles, ["qa"]);
  assert.ok(me.body.permissions.includes("reports.approve"));
  const metrics = await call("GET", "/v1/admin/metrics", "operations");
  assert.equal(typeof metrics.body.byStatus.REQUESTED, "number");
  assert.equal((await call("GET", "/v1/admin/metrics", "customer")).status, 403);

  const audit = await call("GET", "/v1/admin/audit?entityId=JOB-2041", "security_admin");
  assert.equal(audit.status, 200);
  assert.ok(audit.body.some((r: { action: string }) => r.action === "Job action APPROVE"));
  assert.ok(audit.body.some((r: { action: string; before: unknown }) => r.action.startsWith("Report saved") && r.before));
  assert.equal((await call("POST", "/v1/admin/audit/export", "operations", {})).status, 403, "export needs audit.export");
  const csv = await fetch(`${base}/v1/admin/audit/export`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-actor-role": "security_admin", "x-actor-id": "sec-1", "idempotency-key": randomUUID() },
    body: JSON.stringify({ entityId: "JOB-2041" }),
  });
  assert.equal(csv.status, 200);
  assert.match(await csv.text(), /^"Time","Actor"/);
  const logged = await call("GET", "/v1/admin/audit?entityType=audit", "security_admin");
  assert.ok(logged.body.some((r: { actorId: string }) => r.actorId === "sec-1"), "exports are audited");
});

test("CORS allows the workforce origin only", async () => {
  const ok = await fetch(`${base}/v1/me`, { method: "OPTIONS", headers: { origin: "http://localhost:3002" } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:3002");
  const bad = await fetch(`${base}/v1/me`, { method: "OPTIONS", headers: { origin: "http://evil.test" } });
  assert.equal(bad.status, 403);
});

test("AUTH_MODE=oidc: staff realm roles apply; customer realm tokens never get staff roles", async () => {
  const staffKc = fakeIssuer("http://kc.test/realms/pi-staff");
  const customerKc = fakeIssuer("http://kc.test/realms/pi-customers");
  const oidcConfig: Config = { ...config, authMode: "oidc", oidc: { staffIssuer: "http://kc.test/realms/pi-staff", customerIssuer: "http://kc.test/realms/pi-customers", audience: "pi-api", internalBaseUrl: null } };
  const built = createApp(oidcConfig, stores, integrations, {
    verifiers: {
      staff: new OidcVerifier({ issuer: "http://kc.test/realms/pi-staff", audience: "pi-api", fetcher: staffKc.fetcher }),
      customer: new OidcVerifier({ issuer: "http://kc.test/realms/pi-customers", audience: "pi-api", fetcher: customerKc.fetcher }),
    },
  });
  const srv = built.app.listen(0);
  await new Promise((resolve) => srv.once("listening", resolve));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const get = (path: string, token?: string) => fetch(url + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  try {
    assert.equal((await get("/v1/me")).status, 401);
    const staff = await get("/v1/me", staffKc.token({ name: "Asha QA", realm_access: { roles: ["qa", "offline_access"] } }));
    assert.equal(staff.status, 200);
    assert.deepEqual(((await staff.json()) as { roles: string[] }).roles, ["qa"]);
    const sneaky = await get("/v1/ops/jobs", customerKc.token({ realm_access: { roles: ["operations"] } }));
    assert.equal(sneaky.status, 403, "customer realm cannot grant staff roles");
    const forged = await get("/v1/me", fakeIssuer("http://kc.test/realms/pi-staff").token({ realm_access: { roles: ["platform_admin"] } }));
    assert.equal(forged.status, 401, "token signed by another key");
    assert.equal((await get("/v1/me", "x.y.z")).status, 401);
  } finally {
    srv.close();
  }
});

test("inspector submit is rejected until the inspection is complete", async () => {
  // JOB-2042 is assigned to INS-03; only that inspector can see and work on it.
  const ins = (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => call(method, path, "inspector", body, randomUUID(), { "x-actor-id": "INS-03", ...extra });
  assert.equal((await call("POST", "/v1/ops/jobs/JOB-2042/actions", "inspector", { type: "START" })).status, 403, "another inspector cannot start it");
  // Put the scheduled Pune job into progress, then try to submit an incomplete draft.
  assert.equal((await ins("POST", "/v1/ops/jobs/JOB-2042/actions", { type: "START" })).status, 200);
  const draft = { jobId: "JOB-2042", checkedInAt: new Date().toISOString(), results: {}, rooms: [], submittedAt: null, updatedAt: new Date().toISOString() };
  assert.equal((await ins("PUT", "/v1/inspector/jobs/JOB-2042/draft", draft)).status, 200);
  const around = await ins("POST", "/v1/ops/jobs/JOB-2042/actions", { type: "SUBMIT" });
  assert.equal(around.status, 422, "there is no way around the checks");
  assert.match(around.body.type, /submit-the-inspection/);
  const incomplete = await ins("POST", "/v1/inspector/jobs/JOB-2042/submit");
  assert.equal(incomplete.status, 422);
  assert.ok(incomplete.body.errors.length >= 16);

  const checklist = (await ins("GET", "/v1/inspector/jobs/JOB-2042/checklist")).body as { id: string }[];
  const results = Object.fromEntries(
    checklist.map((item) => [item.id, { coverage: "ASSESSED", coverageReason: "", severity: null, observation: "", photoEvidenceIds: [], measurement: "", noEvidenceReason: "" }]),
  );
  const complete = { ...draft, results, updatedAt: new Date().toISOString() };
  assert.equal((await ins("PUT", "/v1/inspector/jobs/JOB-2042/draft", complete, { "if-match": `"${draft.updatedAt}"` })).status, 200);
  const submitted = await ins("POST", "/v1/inspector/jobs/JOB-2042/submit");
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.status, "SUBMITTED");
  assert.equal((await ins("PUT", "/v1/inspector/jobs/JOB-2042/draft", complete)).status, 409, "locked after submit");
});

test("evidence: signed upload to local storage, integrity check, then download", async () => {
  const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("a photo as far as its first bytes say")]);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const slot = await call("POST", "/v1/evidence/uploads", "operations", {
    jobId: "JOB-2042", checklistItemId: "STR-01", fileName: "wall.jpg", contentType: "image/jpeg", sizeBytes: bytes.length, sha256,
  });
  assert.equal(slot.status, 201);
  const url = new URL(slot.body.uploadUrl);
  const local = `${base}${url.pathname}${url.search}`;

  assert.equal((await call("POST", `/v1/evidence/${slot.body.evidenceId}/complete`, "operations")).status, 409, "not uploaded yet");
  const tampered = local.replace(/sig=[^&]+/, "sig=AAAA");
  assert.equal((await fetch(tampered, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: bytes })).status, 403);
  assert.equal((await fetch(local, { method: "PUT", headers: { "content-type": "image/png" }, body: bytes })).status, 400, "content type is part of the link");
  assert.equal((await fetch(local, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: Buffer.concat([bytes, bytes]) })).status, 413);
  const put = await fetch(local, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: bytes });
  assert.equal(put.status, 201, "no bearer token needed: the signature is the permission");

  const done = await call("POST", `/v1/evidence/${slot.body.evidenceId}/complete`, "operations");
  assert.equal(done.status, 200);
  assert.equal(done.body.status, "STORED");
  const file = await fetch(`${base}/v1/evidence/${slot.body.evidenceId}/content`, { headers: { "x-actor-role": "operations" } });
  assert.equal(file.status, 200);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
  assert.equal((await fetch(`${base}/v1/evidence/${slot.body.evidenceId}/content`, { headers: { "x-actor-role": "customer" } })).status, 404, "customers only see evidence of their own delivered reports");
});

test("evidence: a file that does not match its declared hash is rejected", async () => {
  const bytes = Buffer.from("original");
  const slot = await call("POST", "/v1/evidence/uploads", "operations", {
    jobId: "JOB-2042", checklistItemId: "STR-02", fileName: "a.jpg", contentType: "image/jpeg", sizeBytes: bytes.length, sha256: "b".repeat(64),
  });
  const url = new URL(slot.body.uploadUrl);
  assert.equal((await fetch(`${base}${url.pathname}${url.search}`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: bytes })).status, 201);
  const done = await call("POST", `/v1/evidence/${slot.body.evidenceId}/complete`, "operations");
  assert.equal(done.status, 422);
});

test("evidence: inspectors upload only for their own jobs", async () => {
  const body = { jobId: "JOB-2042", checklistItemId: "STR-03", fileName: "c.jpg", contentType: "image/jpeg", sizeBytes: 10, sha256: "c".repeat(64) };
  const other = await call("POST", "/v1/evidence/uploads", "inspector", body, randomUUID(), { "x-actor-id": "INS-01" });
  assert.equal(other.status, 404, "JOB-2042 belongs to INS-03");
  const own = await call("POST", "/v1/evidence/uploads", "inspector", body, randomUUID(), { "x-actor-id": "INS-03" });
  assert.equal(own.status, 201);
  const peek = await fetch(`${base}/v1/evidence/${own.body.evidenceId}`, { headers: { "x-actor-role": "inspector", "x-actor-id": "INS-01" } });
  assert.equal(peek.status, 404);
  assert.equal((await call("POST", "/v1/evidence/uploads", "operations", { ...body, jobId: "JOB-9999" })).status, 404, "unknown job");
});

test("evidence: the phone's thumbnail is checked and served for lists; videos are accepted", async () => {
  const ins = { "x-actor-id": "INS-03" };
  const put = async (uploadUrl: string, type: string, body: Buffer) => {
    const u = new URL(uploadUrl);
    return fetch(`${base}${u.pathname}${u.search}`, { method: "PUT", headers: { "content-type": type }, body });
  };
  const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("full-size photo bytes")]);
  const slot = await call("POST", "/v1/evidence/uploads", "inspector", { jobId: "JOB-2042", checklistItemId: "STR-04", fileName: "crack.jpg", contentType: "image/jpeg", sizeBytes: photo.length, sha256: createHash("sha256").update(photo).digest("hex") }, randomUUID(), ins);
  assert.equal((await put(slot.body.uploadUrl, "image/jpeg", photo)).status, 201);
  assert.equal((await call("POST", `/v1/evidence/${slot.body.evidenceId}/complete`, "inspector", undefined, randomUUID(), ins)).status, 200);
  const id = slot.body.evidenceId as string;

  // No thumbnail yet: the list asks for one and gets the full file.
  const before = await fetch(`${base}/v1/evidence/${id}/content?variant=thumb`, { headers: { "x-actor-role": "operations" } });
  assert.equal(before.headers.get("x-evidence-variant"), "full");

  // Not a JPEG: refused, and the photo itself is untouched.
  const fake = Buffer.alloc(200, 1);
  const bad = await call("POST", `/v1/evidence/${id}/thumbnail`, "inspector", { sizeBytes: fake.length, sha256: createHash("sha256").update(fake).digest("hex") }, randomUUID(), ins);
  assert.equal(bad.status, 201);
  assert.equal((await put(bad.body.uploadUrl, "image/jpeg", fake)).status, 201);
  assert.equal((await call("POST", `/v1/evidence/${id}/thumbnail/complete`, "inspector", undefined, randomUUID(), ins)).status, 422);

  const thumb = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
  const t = await call("POST", `/v1/evidence/${id}/thumbnail`, "inspector", { sizeBytes: thumb.length, sha256: createHash("sha256").update(thumb).digest("hex") }, randomUUID(), ins);
  assert.equal(t.status, 201);
  assert.equal((await call("POST", `/v1/evidence/${id}/thumbnail`, "inspector", { sizeBytes: 999_999, sha256: "a".repeat(64) }, randomUUID(), ins)).status, 400, "thumbnails are small");
  assert.equal((await put(t.body.uploadUrl, "image/jpeg", thumb)).status, 201);
  assert.equal((await call("POST", `/v1/evidence/${id}/thumbnail/complete`, "inspector", undefined, randomUUID(), ins)).status, 200);
  const small = await fetch(`${base}/v1/evidence/${id}/content?variant=thumb`, { headers: { "x-actor-role": "operations" } });
  assert.equal(small.headers.get("x-evidence-variant"), "thumb");
  assert.deepEqual(Buffer.from(await small.arrayBuffer()), thumb);
  const full = await fetch(`${base}/v1/evidence/${id}/content`, { headers: { "x-actor-role": "operations" } });
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), photo, "the full file is unchanged");
  assert.equal((await call("POST", `/v1/evidence/${id}/thumbnail`, "inspector", { sizeBytes: thumb.length, sha256: "a".repeat(64) }, randomUUID(), { "x-actor-id": "INS-01" })).status, 404, "only for own jobs");

  const clip = await call("POST", "/v1/evidence/uploads", "inspector", { jobId: "JOB-2042", checklistItemId: "PLB-01", fileName: "leak.mov", contentType: "video/quicktime", sizeBytes: 12_000_000, sha256: "d".repeat(64), resumable: true }, randomUUID(), ins);
  assert.equal(clip.status, 201, JSON.stringify(clip.body));
  assert.equal((await call("POST", `/v1/evidence/${clip.body.evidenceId}/thumbnail`, "inspector", { sizeBytes: 300, sha256: "a".repeat(64) }, randomUUID(), ins)).status, 422, "thumbnails are for photos");
});

test("customer journey: intake → booking → payment → schedule → inspection → QA → report → delivered to the customer only", async () => {
  const as = (who: string) => ({ "x-actor-id": who, "x-actor-name": `Buyer ${who}`, "x-actor-email": `${who}@example.test` });
  const cust = (method: string, path: string, body?: unknown, who = "cust-A") => call(method, path, "customer", body, randomUUID(), as(who));
  const created = await cust("POST", "/v1/properties", {
    sourceMode: "address", source: "Flat 4, Journey Heights, Vijay Nagar, Indore", propertyType: "Apartment", intent: "Considering purchase", city: "Indore", bedrooms: "2",
    consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() },
  });
  assert.equal(created.status, 201);
  const pid = created.body.id as string;

  assert.equal((await cust("GET", "/v1/me/properties")).body.filter((p: { id: string }) => p.id === pid).length, 1);
  assert.equal((await cust("GET", "/v1/me/properties", undefined, "cust-B")).body.some((p: { id: string }) => p.id === pid), false);
  assert.equal((await cust("GET", `/v1/properties/${pid}`, undefined, "cust-B")).status, 404, "other customers cannot see it");

  const bookingBody = { product: "Inspection + Report", notes: "Check the bathroom", accessContact: "Seller agent", preferredDates: ["2027-04-05"], phone: "98765 43210", whatsappOptIn: true };
  assert.equal((await cust("POST", `/v1/properties/${pid}/inspection-requests`, bookingBody)).status, 422, "terms and privacy notice must be accepted first");
  const booked = await cust("POST", `/v1/properties/${pid}/inspection-requests`, { ...bookingBody, acceptPolicies: true });
  assert.equal(booked.status, 201);
  assert.equal(booked.body.status, "REQUESTED");
  assert.equal(booked.body.priceInr, 8999);
  assert.equal((await cust("POST", `/v1/properties/${pid}/inspection-requests`, { product: "Inspection + Report" })).status, 409, "one open inspection per property");
  assert.equal((await cust("POST", `/v1/properties/${pid}/inspection-requests`, { product: "Inspection + Report" }, "cust-B")).status, 404);
  const jobId = booked.body.id as string;

  assert.equal((await call("POST", "/v1/admin/payments", "operations", { jobId, kind: "PAYMENT", amountInr: 8999, method: "UPI", reference: "UTR-JOURNEY-1" })).status, 201);
  assert.equal((await call("POST", `/v1/ops/jobs/${jobId}/actions`, "operations", { type: "SCHEDULE", inspectorId: "INS-01", scheduledAt: "2027-04-05T10:00:00+05:30" })).status, 200);

  const ins = (method: string, path: string, body?: unknown) => call(method, path, "inspector", body, randomUUID(), { "x-actor-id": "INS-01" });
  const myJobs = (await ins("GET", "/v1/inspector/jobs")).body as { id: string; address: string; accessContact: string }[];
  const mine = myJobs.find((j) => j.id === jobId);
  assert.ok(mine, "scheduling puts the job in the inspector's app");
  assert.match(mine.address, /Journey Heights/);
  assert.equal(mine.accessContact, "Seller agent");

  const checklist = (await ins("GET", `/v1/inspector/jobs/${jobId}/checklist`)).body as { id: string }[];
  const first = checklist[0]?.id ?? "";
  const results: Record<string, Record<string, unknown>> = Object.fromEntries(checklist.map((item) => [item.id, { coverage: "ASSESSED", coverageReason: "", severity: null, observation: "", photoEvidenceIds: [], measurement: "", noEvidenceReason: "" }]));
  // The inspector photographs the crack: signed upload, then the server checks the hash.
  const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("crack photo bytes")]);
  const photoSlot = await ins("POST", "/v1/evidence/uploads", { jobId, checklistItemId: first, fileName: "crack.jpg", contentType: "image/jpeg", sizeBytes: photo.length, sha256: createHash("sha256").update(photo).digest("hex") });
  assert.equal(photoSlot.status, 201);
  const slotUrl = new URL(photoSlot.body.uploadUrl);
  assert.equal((await fetch(`${base}${slotUrl.pathname}${slotUrl.search}`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: photo })).status, 201);
  assert.equal((await ins("POST", `/v1/evidence/${photoSlot.body.evidenceId}/complete`)).status, 200);
  results[first] = { ...results[first], severity: "MEDIUM", observation: "Hairline crack above the window", photoEvidenceIds: [photoSlot.body.evidenceId] };
  const draft = { jobId, checkedInAt: new Date().toISOString(), results, rooms: [], submittedAt: null, updatedAt: new Date().toISOString() };
  assert.equal((await ins("PUT", `/v1/inspector/jobs/${jobId}/draft`, draft)).status, 200);
  assert.equal((await call("GET", `/v1/ops/jobs/${jobId}`, "operations")).body.status, "IN_PROGRESS", "the check-in in the draft starts the inspection");
  const submitted = await ins("POST", `/v1/inspector/jobs/${jobId}/submit`);
  assert.equal(submitted.status, 200);
  assert.deepEqual(submitted.body.qa.map((q: { findingId: string }) => q.findingId), [`F-${first}`], "QA gets what the inspector recorded");

  const qa = (body: unknown) => call("POST", `/v1/ops/jobs/${jobId}/actions`, "qa", body);
  assert.equal((await qa({ type: "BEGIN_QA" })).status, 200);
  assert.equal((await qa({ type: "SET_QA", findingId: `F-${first}`, decision: "APPROVED", note: "" })).status, 200);
  const started = await call("POST", `/v1/admin/reports/${jobId}`, "qa");
  assert.equal(started.status, 201);
  const f = started.body.report.findings[0];
  assert.equal(f.summary, "Hairline crack above the window", "report finding pre-filled from the inspection");
  const r = started.body.report;
  const complete = {
    inspectedOn: "2027-04-05", decisionSignal: "Proceed with one check.", summary: "One minor crack observed.", nextSteps: "Ask a structural engineer to look at it.", basis: r.basis,
    systems: r.systems.map((x: { system: string }) => ({ system: x.system, coverage: "ASSESSED", note: "" })),
    findings: [{ ...f, location: "Living room", recommendation: "Engineer review.", estimateMin: 2000, estimateMax: 5000, professionalReview: "REQUIRED" }],
  };
  const saved = await call("PUT", `/v1/admin/reports/${jobId}`, "qa", complete, randomUUID(), { "if-match": started.headers.get("etag") ?? "" });
  assert.deepEqual(saved.body.problems, []);
  assert.equal((await qa({ type: "APPROVE" })).status, 200);
  assert.equal((await cust("GET", `/v1/properties/${pid}/workspace`)).status, 404, "nothing visible before delivery");
  assert.equal((await call("POST", `/v1/ops/jobs/${jobId}/actions`, "operations", { type: "DELIVER" })).status, 200);

  const ws = await cust("GET", `/v1/properties/${pid}/workspace`);
  assert.equal(ws.status, 200);
  assert.equal(ws.body.isSample, false);
  assert.equal(ws.body.report.findings[0].title, f.title);
  assert.deepEqual(ws.body.report.remediation, { min: 2000, max: 5000 });
  assert.equal(ws.body.report.aiSynthesis, null);
  const linked = ws.body.report.findings[0].evidence;
  assert.deepEqual(linked.map((e: { id: string }) => e.id), [photoSlot.body.evidenceId], "the finding shows its own photo");
  const own = await fetch(`${base}${linked[0].contentPath}`, { headers: { "x-actor-role": "customer", "x-actor-id": "cust-A" } });
  assert.equal(own.status, 200);
  assert.deepEqual(Buffer.from(await own.arrayBuffer()), photo);
  assert.equal((await fetch(`${base}${linked[0].contentPath}`, { headers: { "x-actor-role": "customer", "x-actor-id": "cust-B" } })).status, 404);
  const qaList = await call("GET", `/v1/admin/jobs/${jobId}/evidence`, "qa");
  assert.equal(qaList.body.length, 1);
  assert.equal((await cust("GET", `/v1/properties/${pid}/workspace`, undefined, "cust-B")).status, 404, "another customer cannot read it");
  const list = (await cust("GET", "/v1/me/properties")).body.find((p: { id: string }) => p.id === pid);
  assert.equal(list.reportAvailable, true);
  assert.equal(list.jobs[0].status, "DELIVERED");
  assert.equal("internalNotes" in list.jobs[0], false, "customers never see internal notes");

  await relay.drain();
  const sent = (integrations.notifier as LogNotifier).sent.filter((n) => n.jobId === jobId);
  assert.deepEqual(
    [...new Set(sent.map((n) => n.template))].sort(),
    ["inspection-scheduled", "payment-received", "report-ready"],
    "the customer hears about payment, scheduling and the report",
  );
  assert.ok(sent.some((n) => n.channel === "email" && n.to === "cust-A@example.test"));
  assert.ok(sent.some((n) => n.channel === "whatsapp" && n.to === "+919876543210"), "WhatsApp because they opted in");
});

test("online payment: customer pays through a Razorpay link; the signed webhook marks the job paid", async () => {
  const fakeRzp: typeof fetch = async () => new Response(JSON.stringify({ id: "plink_T1", short_url: "https://rzp.io/i/test", expire_by: Math.floor(Date.now() / 1000) + 86400 }), { status: 200 });
  const gateway = new RazorpayGateway({ keyId: "rzp_test", keySecret: "s", webhookSecret: "whsec_test", fetch: fakeRzp });
  const built = createApp(config, stores, { ...integrations, payments: gateway });
  const srv = built.app.listen(0);
  await new Promise((resolve) => srv.once("listening", resolve));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const req = async (method: string, path: string, who: string, body?: unknown) => {
    const r = await fetch(url + path, { method, headers: { "content-type": "application/json", "x-actor-role": "customer", "x-actor-id": who, "x-actor-email": `${who}@example.test`, "idempotency-key": randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  };
  try {
    const p = await req("POST", "/v1/properties", "cust-pay", { sourceMode: "address", source: "Plot 9, Pay Street, Indore", propertyType: "Villa", intent: "Considering purchase", city: "Indore", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } });
    const job = await req("POST", `/v1/properties/${p.body.id}/inspection-requests`, "cust-pay", { product: "Inspection + Report", acceptPolicies: true });
    assert.equal(job.body.payOnline, true);
    assert.equal((await req("POST", `/v1/me/jobs/${job.body.id}/payment-link`, "cust-other")).status, 404);
    const link = await req("POST", `/v1/me/jobs/${job.body.id}/payment-link`, "cust-pay");
    assert.equal(link.status, 201);
    assert.equal(link.body.url, "https://rzp.io/i/test");

    const event = Buffer.from(JSON.stringify({ event: "payment_link.paid", payload: { payment_link: { entity: { id: "plink_T1", reference_id: job.body.id, amount_paid: 899_900 } }, payment: { entity: { id: "pay_T1", method: "upi" } } } }));
    const hook = (sig: string) => fetch(`${url}/v1/payments/webhooks/razorpay`, { method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": sig }, body: event });
    assert.equal((await hook("bad")).status, 401);
    const good = createHmac("sha256", "whsec_test").update(event).digest("hex");
    assert.deepEqual(await (await hook(good)).json(), { status: "recorded" });
    assert.deepEqual(await (await hook(good)).json(), { status: "already-recorded" }, "retries are harmless");

    const mine = (await req("GET", "/v1/me/properties", "cust-pay")).body.find((x: { id: string }) => x.id === p.body.id);
    assert.equal(mine.jobs[0].payment, "PAID");
    assert.equal(mine.jobs[0].payOnline, false);
    const records = (await call("GET", `/v1/admin/payments?jobId=${job.body.id}`, "operations")).body;
    assert.equal(records[0].method, "GATEWAY");
    assert.equal(records[0].reference, "pay_T1");
  } finally {
    srv.close();
  }
});

test("W2 support: questions, internal notes, disputes through the SSOT 90 stages, refund outcome", async () => {
  const cust = (method: string, path: string, body?: unknown, who = "cust-A") => call(method, path, "customer", body, randomUUID(), { "x-actor-id": who, "x-actor-name": `Buyer ${who}` });
  const q = await cust("POST", "/v1/me/cases", { kind: "QUESTION", subject: "Report timing", text: "When will my report be ready please?" });
  assert.equal(q.status, 201);
  assert.equal((await call("POST", `/v1/admin/cases/${q.body.id}/messages`, "operations", { text: "Check QA queue first", internal: true })).status, 200);
  assert.equal((await call("POST", `/v1/admin/cases/${q.body.id}/messages`, "operations", { text: "Tomorrow evening." })).status, 200);
  const seen = await cust("GET", `/v1/me/cases/${q.body.id}`);
  assert.equal(seen.body.messages.length, 2, "internal note hidden from the customer");
  assert.equal((await cust("GET", `/v1/me/cases/${q.body.id}`, undefined, "cust-B")).status, 404);
  assert.equal((await call("GET", "/v1/admin/cases", "customer")).status, 403);

  // Dispute about the delivered journey job of cust-A.
  const mine = (await cust("GET", "/v1/me/properties")).body as { jobs: { id: string; status: string; payment: string }[] }[];
  const delivered = mine.flatMap((p) => p.jobs).find((j) => j.status === "DELIVERED" && j.payment === "PAID");
  assert.ok(delivered, "journey job exists");
  const d = await cust("POST", "/v1/me/cases", { kind: "DISPUTE", subject: "Crack finding is wrong", text: "There is no crack above the window, please check.", jobId: delivered.id });
  assert.equal(d.status, 201);
  assert.equal(d.body.stage, "COMPLAINT");
  const stage = (to: string) => call("PUT", `/v1/admin/cases/${d.body.id}/stage`, "operations", { stage: to });
  assert.equal((await stage("PLATFORM_REVIEW")).status, 409, "stages cannot be skipped");
  for (const to of ["EVIDENCE_COLLECTION", "PROVIDER_RESPONSE", "PLATFORM_REVIEW", "RESOLUTION"]) assert.equal((await stage(to)).status, 200, to);
  assert.equal((await call("POST", `/v1/admin/cases/${d.body.id}/outcome`, "qa", { kind: "REFUND", note: "Finding not supported by the photos." })).status, 403, "QA cannot decide disputes");
  const out = await call("POST", `/v1/admin/cases/${d.body.id}/outcome`, "operations", { kind: "REFUND", note: "Finding not supported by the photos; full refund." });
  assert.equal(out.status, 200);
  assert.equal(out.body.status, "RESOLVED");
  const job = (await call("GET", `/v1/ops/jobs/${delivered.id}`, "operations")).body;
  assert.equal(job.payment, "REFUND_PENDING", "refund outcome hands the payout to operations");
  assert.equal(job.status, "DELIVERED");
});

test("W2 documents: customer uploads, staff review, live in the workspace; missing list", async () => {
  const cust = (method: string, path: string, body?: unknown, who = "cust-A") => call(method, path, "customer", body, randomUUID(), { "x-actor-id": who });
  const prop = (await cust("GET", "/v1/me/properties")).body.find((p: { reportAvailable: boolean }) => p.reportAvailable);
  const bytes = Buffer.from("%PDF-1.4 sale deed");
  const slot = await cust("POST", `/v1/properties/${prop.id}/documents/uploads`, { type: "Sale deed", fileName: "deed.pdf", contentType: "application/pdf", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), documentDate: "2019-04-01" });
  assert.equal(slot.status, 201);
  assert.equal((await cust("POST", `/v1/properties/${prop.id}/documents/uploads`, { type: "Sale deed", fileName: "x.pdf", contentType: "application/pdf", sizeBytes: 1, sha256: "a".repeat(64) }, "cust-B")).status, 404);
  const u = new URL(slot.body.uploadUrl);
  assert.equal((await fetch(`${base}${u.pathname}${u.search}`, { method: "PUT", headers: { "content-type": "application/pdf" }, body: bytes })).status, 201);
  assert.equal((await cust("POST", `/v1/documents/${slot.body.documentId}/complete`)).status, 200);

  const queue = await call("GET", "/v1/admin/documents?status=UPLOADED", "qa");
  assert.ok(queue.body.some((x: { id: string }) => x.id === slot.body.documentId));
  const set = (body: unknown) => call("PUT", `/v1/admin/documents/${slot.body.documentId}/status`, "qa", body);
  assert.equal((await set({ status: "PROFESSIONALLY_REVIEWED", note: "Chain verified to 2019" })).status, 422, "needs a named reviewer");
  assert.equal((await set({ status: "PROFESSIONALLY_REVIEWED", note: "Chain verified to 2019", reviewer: "Adv. R. Mehta" })).status, 200);

  const ws = await cust("GET", `/v1/properties/${prop.id}/workspace`);
  const doc = ws.body.records.documents.find((x: { id: string }) => x.id === slot.body.documentId);
  assert.equal(doc.status, "PROFESSIONALLY_REVIEWED");
  assert.equal(ws.body.report.documentCount, 1);
  assert.ok(!ws.body.records.missingDocuments.some((m: { type: string }) => m.type === "Sale deed"));
  assert.ok(ws.body.records.missingDocuments.some((m: { type: string }) => m.type === "Encumbrance certificate"));
  const file = await fetch(`${base}/v1/documents/${slot.body.documentId}/content`, { headers: { "x-actor-role": "customer", "x-actor-id": "cust-A" } });
  assert.equal(file.status, 200);
});

test("W2 customers & properties: search, duplicates, merge only within one customer", async () => {
  const mk = (who: string, source: string) =>
    call("POST", "/v1/properties", "customer", { sourceMode: "address", source, propertyType: "Apartment", intent: "Considering purchase", city: "Indore", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } }, randomUUID(), { "x-actor-id": who });
  const a = await mk("cust-dup", "Flat 7, Lotus Enclave, Palasia");
  const b = await mk("cust-dup", "7 Lotus Enclave Palasia Indore");
  const c = await mk("cust-other", "Lotus Enclave flat 7 Palasia");
  const found = await call("GET", "/v1/admin/properties?q=lotus", "operations");
  assert.ok(found.body.length >= 3);
  assert.equal((await call("GET", "/v1/admin/properties?q=lotus", "inspector")).status, 403);
  const detail = await call("GET", `/v1/admin/properties/${a.body.id}`, "operations");
  assert.ok(detail.body.duplicates.some((d: { id: string }) => d.id === b.body.id));
  assert.equal((await call("POST", `/v1/admin/properties/${c.body.id}/merge`, "operations", { into: a.body.id })).status, 422, "never across customers");
  const merged = await call("POST", `/v1/admin/properties/${b.body.id}/merge`, "operations", { into: a.body.id });
  assert.equal(merged.status, 200);
  const list = (await call("GET", "/v1/me/properties", "customer", undefined, randomUUID(), { "x-actor-id": "cust-dup" })).body;
  assert.deepEqual(list.map((p: { id: string }) => p.id), [a.body.id], "the merged duplicate disappears from the customer's list");
});

test("W2 checklists: draft → review → second-person approval publishes; new jobs pin the new version", async () => {
  const admin = (method: string, path: string, body?: unknown) => call(method, path, "platform_admin", body, randomUUID(), { "x-actor-id": "admin-1" });
  const draft = await admin("POST", "/v1/admin/checklists/RES-V0/new-version");
  assert.equal(draft.status, 201);
  assert.equal(draft.body.id, "RES-V1");
  const items = [...draft.body.items, { id: "WTR-01", category: "Plumbing", label: "Water tank", guidance: "Check the overhead tank for leaks and lid.", taxonomy: { defectCategory: "Leak", typicalSeverity: "MEDIUM", evidenceRequirement: "Photo of tank and base", recommendedAction: "Plumber review", escalationCriteria: "Active leak", professionalReview: false, reinspection: false } }];
  assert.equal((await admin("PUT", "/v1/admin/checklists/RES-V1", { title: draft.body.title, items, changeNote: "Added water tank" })).status, 200);
  assert.equal((await admin("POST", "/v1/admin/checklists/RES-V1/submit")).status, 200);
  assert.equal((await call("POST", "/v1/admin/checklists/RES-V1/approve", "inspector_lead", undefined, randomUUID(), { "x-actor-id": "admin-1" })).status, 409, "author cannot approve");
  const ok = await call("POST", "/v1/admin/checklists/RES-V1/approve", "inspector_lead", undefined, randomUUID(), { "x-actor-id": "lead-1" });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, "PUBLISHED");
  assert.equal((await admin("GET", "/v1/admin/checklists/RES-V0")).body.status, "RETIRED");

  // Old jobs keep RES-V0; a newly scheduled job gets RES-V1 (with the new item).
  const old = (await call("GET", "/v1/inspector/jobs/JOB-2041/checklist", "operations")).body as { id: string }[];
  assert.ok(!old.some((i) => i.id === "WTR-01"));
  const cust = (method: string, path: string, body?: unknown) => call(method, path, "customer", body, randomUUID(), { "x-actor-id": "cust-chk" });
  const p = await cust("POST", "/v1/properties", { sourceMode: "address", source: "House 3, Checklist Colony, Indore", propertyType: "Independent home", intent: "Considering purchase", city: "Indore", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } });
  const booked = await cust("POST", `/v1/properties/${p.body.id}/inspection-requests`, { product: "Inspection + Report", acceptPolicies: true });
  await call("POST", "/v1/admin/payments", "operations", { jobId: booked.body.id, kind: "PAYMENT", amountInr: 8999, method: "CASH", reference: "RCPT-CHK-1" });
  assert.equal((await call("POST", `/v1/ops/jobs/${booked.body.id}/actions`, "operations", { type: "SCHEDULE", inspectorId: "INS-02", scheduledAt: "2027-05-10T10:00:00+05:30" })).status, 200);
  const fresh = (await call("GET", `/v1/inspector/jobs/${booked.body.id}/checklist`, "operations")).body as { id: string }[];
  assert.ok(fresh.some((i) => i.id === "WTR-01"));
});

test("W3: settings change prices for new bookings; analytics, AI usage and integrations status", async () => {
  const admin = (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => call(method, path, "platform_admin", body, randomUUID(), extra);
  const current = await admin("GET", "/v1/admin/settings");
  assert.equal(current.status, 200);
  assert.equal((await call("GET", "/v1/admin/settings", "operations")).status, 403);
  const products = current.body.products.map((p: { name: string }) => (p.name === "Digital Review" ? { ...p, priceInr: 3900, available: true } : p));
  const aiPrices = [{ provider: "anthropic", model: "test-model", inputPerMillionInr: 250, outputPerMillionInr: 1250 }];
  assert.equal((await admin("PUT", "/v1/admin/settings", { products, aiPrices }, { "if-match": '"99"' })).status, 412);
  const bad = await admin("PUT", "/v1/admin/settings", { products: products.map((p: object) => ({ ...p, priceInr: 5 })), aiPrices }, { "if-match": current.headers.get("etag") ?? "" });
  assert.equal(bad.status, 422);
  assert.equal((await admin("PUT", "/v1/admin/settings", { products, aiPrices }, { "if-match": current.headers.get("etag") ?? "" })).status, 200);

  const offered = await call("GET", "/v1/products", "customer");
  assert.equal(offered.body.find((p: { name: string }) => p.name === "Digital Review").priceInr, 3900);
  const cust = (method: string, path: string, body?: unknown) => call(method, path, "customer", body, randomUUID(), { "x-actor-id": "cust-w3" });
  const p = await cust("POST", "/v1/properties", { sourceMode: "address", source: "Flat 1, Settings Tower, Indore", propertyType: "Apartment", intent: "Considering purchase", city: "Indore", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } });
  const booked = await cust("POST", `/v1/properties/${p.body.id}/inspection-requests`, { product: "Digital Review", acceptPolicies: true });
  assert.equal(booked.body.priceInr, 3900, "new bookings use the price from Settings");

  const a = await call("GET", "/v1/admin/analytics?from=2020-01-01", "operations");
  assert.equal(a.status, 200);
  assert.ok(a.body.funnel.inspectionsRequested >= 1);
  assert.equal(typeof a.body.money.netInr, "number");
  assert.equal((await call("GET", "/v1/admin/analytics", "inspector")).status, 403);

  const usage = await admin("GET", "/v1/admin/ai-usage");
  assert.equal(usage.status, 200);
  assert.ok(Array.isArray(usage.body.rows));

  const status = await call("GET", "/v1/admin/integrations", "security_admin");
  assert.equal(status.status, 200);
  assert.ok(status.body.some((r: { area: string; configured: boolean }) => r.area === "Online payment" && r.configured === false));
  assert.ok(!JSON.stringify(status.body).includes("test-only-signing-key"), "never shows secrets");
});

test("assistant: sample answers work, free questions wait until the assistant has passed its evaluation", async () => {
  const own = (await call("GET", "/v1/me/properties", "customer", undefined, randomUUID(), { "x-actor-id": "cust-A" })).body.find((p: { reportAvailable: boolean }) => p.reportAvailable);
  assert.ok(own, "cust-A has a delivered report from the journey test");
  const other = await call("POST", `/v1/properties/${own.id}/assistant`, "customer", { question: "Is the roof waterproof?" }, randomUUID(), { "x-actor-id": "cust-B" });
  assert.equal(other.status, 404, "customers cannot ask about other customers' properties");
  const sample = await call("POST", "/v1/properties/PI-IND-2026-000184/assistant", "customer", { question: "Which documents need review?" });
  assert.equal(sample.status, 200);
  assert.equal(sample.body.isSample, true);
  const free = await call("POST", "/v1/properties/PI-IND-2026-000184/assistant", "customer", { question: "Is the roof waterproof?" });
  assert.equal(free.status, 503);
  assert.match(free.body.type, /ai-not-released$/);
});

test("privacy: consent at booking, data export, deletion waits for open work, then anonymises and erases", async () => {
  const who = "cust-priv";
  const cust = (method: string, path: string, body?: unknown) => call(method, path, "customer", body, randomUUID(), { "x-actor-id": who, "x-actor-name": "Priya Test", "x-actor-email": "priya@example.test" });
  const p = await cust("POST", "/v1/properties", {
    sourceMode: "address", source: "Flat 9, Privacy Towers, Palasia, Indore", propertyType: "Apartment", intent: "Considering purchase", city: "Indore",
    consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() },
  });
  assert.equal(p.status, 201);
  const pid = p.body.id as string;
  assert.equal((await cust("GET", "/v1/me/privacy")).body.needsAcceptance, true);
  const booked = await cust("POST", `/v1/properties/${pid}/inspection-requests`, { product: "Inspection + Report", phone: "98765 11111", accessContact: "Seller, 98111 22222", acceptPolicies: true });
  assert.equal(booked.status, 201);
  const privacy = await cust("GET", "/v1/me/privacy");
  assert.equal(privacy.body.needsAcceptance, false);
  assert.equal(privacy.body.consents.service.termsVersion, privacy.body.policies.termsVersion);
  assert.equal((await cust("POST", "/v1/me/consents", { purpose: "ai-training", granted: true })).status, 201);
  assert.equal((await cust("POST", "/v1/me/consents", { purpose: "service", granted: false })).status, 422);

  const bytes = Buffer.from("%PDF-1.4 private deed");
  const slot = await cust("POST", `/v1/properties/${pid}/documents/uploads`, { type: "Sale deed", fileName: "priya-deed.pdf", contentType: "application/pdf", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
  const u = new URL(slot.body.uploadUrl);
  assert.equal((await fetch(`${base}${u.pathname}${u.search}`, { method: "PUT", headers: { "content-type": "application/pdf" }, body: bytes })).status, 201);
  assert.equal((await cust("POST", `/v1/documents/${slot.body.documentId}/complete`)).status, 200);

  const exported = await cust("POST", "/v1/me/data-export");
  assert.equal(exported.status, 200);
  assert.equal(exported.body.account.email, "priya@example.test");
  assert.equal(exported.body.bookings[0].phone, "+919876511111");
  assert.equal(exported.body.documents.length, 1);
  assert.equal(exported.body.consents.length, 2);
  assert.equal(exported.body.bookings[0].internalNotes, undefined, "internal notes are not exported");

  const request = await cust("POST", "/v1/me/deletion-request", { reason: "Bought elsewhere" });
  assert.equal(request.status, 201);
  assert.equal((await cust("POST", "/v1/me/deletion-request", {})).status, 409, "one open request at a time");
  const rid = request.body.id as string;
  assert.equal((await call("GET", `/v1/admin/privacy/requests/${rid}`, "operations")).status, 403);
  const plan = await call("GET", `/v1/admin/privacy/requests/${rid}`, "security_admin");
  assert.equal(plan.body.plan.holds.length, 1, "the booking is still open");
  assert.equal((await call("POST", `/v1/admin/privacy/requests/${rid}/complete`, "security_admin")).status, 409);

  const jobId = booked.body.id as string;
  const money = (kind: string) => call("POST", "/v1/admin/payments", "operations", { jobId, kind, amountInr: 8999, method: "UPI", reference: `UTR-PRIV-${kind}` });
  assert.equal((await money("PAYMENT")).status, 201);
  // Planning the visit copies the contact into the inspector's app.
  assert.equal((await call("POST", `/v1/ops/jobs/${jobId}/actions`, "operations", { type: "SCHEDULE", inspectorId: "INS-01", scheduledAt: "2027-06-15T10:00:00+05:30" })).status, 200);
  assert.match((await stores.inspectionJobs.get(jobId))!.data.accessContact, /98111 22222/);
  assert.equal((await call("POST", `/v1/ops/jobs/${jobId}/actions`, "operations", { type: "CANCEL", reason: "Customer withdrew" })).status, 200);
  assert.equal((await money("REFUND")).status, 201);
  const done = await call("POST", `/v1/admin/privacy/requests/${rid}/complete`, "security_admin");
  assert.equal(done.status, 200);
  assert.deepEqual(done.body.request.outcome, { jobsAnonymised: 1, casesAnonymised: 0, documentsErased: 1, propertiesUnlinked: 1, consentsUnlinked: 2 });
  assert.match(done.body.nextStep, /Keycloak/);

  const job = (await call("GET", `/v1/ops/jobs/${jobId}`, "operations")).body;
  assert.equal(job.customerName, "Deleted customer");
  assert.equal(job.customerPhone, null);
  assert.equal(job.accessContact, undefined);
  assert.equal(job.priceInr, 8999, "the business record stays");
  assert.equal((await cust("GET", "/v1/me/properties")).body.length, 0, "no longer linked to the account");
  const file = await fetch(`${base}/v1/documents/${slot.body.documentId}/content`, { headers: { "x-actor-role": "qa", "x-actor-id": "qa-1" } });
  assert.notEqual(file.status, 200, "the file is gone");
  const audit = (await call("GET", `/v1/admin/audit?entityId=${rid}`, "security_admin")).body as { action: string }[];
  assert.ok(audit.some((a) => a.action === "Customer data deleted"));
  // Wherever it was copied to: no record still says who the customer is. (The audit log is kept on its own rules.)
  for (const [name, store] of Object.entries(stores)) {
    if (typeof (store as { list?: unknown }).list !== "function" || name === "audit") continue;
    const left = (await (store as AggregateStore<unknown>).list()).map((r) => JSON.stringify(r)).filter((r) => /98111 ?22222|98765 ?11111|priya/i.test(r));
    assert.deepEqual(left, [], name);
  }
});

test("Admin: products, city prices, offers, cities, the banner and switches are saved; older bodies keep them", async () => {
  const admin = (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => call(method, path, "platform_admin", body, randomUUID(), extra);
  const start = await admin("GET", "/v1/admin/settings");
  type P = { name: string; priceInr: number; description: string; available: boolean; siteVisit: boolean; cityPrices: { city: string; priceInr: number }[] };
  const products = [...(start.body.products as P[]), { name: "Pre-handover check", description: "A visit before you take possession.", priceInr: 9900, available: true, siteVisit: true, cityPrices: [{ city: " Pune ", priceInr: 10900 }] }];
  const offers = [{ id: "O1", label: "Launch offer", code: " launch10 ", kind: "PERCENT", value: 10, products: [], cities: [], validFrom: "2026-12-01", validTo: null, maxUses: 50, active: true }];
  const saved = await admin("PUT", "/v1/admin/settings", {
    products, aiPrices: start.body.aiPrices, offers, cities: ["Indore", "Pune"], features: { assistant: false },
    announcement: { text: "Now in Pune.", tone: "info", active: true, startsAt: null, endsAt: null },
  }, { "if-match": start.headers.get("etag") ?? "" });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.products[products.length - 1].cityPrices, [{ city: "Pune", priceInr: 10900 }]);
  assert.deepEqual([saved.body.offers[0].code, saved.body.offers[0].validFrom], ["LAUNCH10", "2026-12-01T00:00:00.000Z"]);
  assert.deepEqual(saved.body.features, { bookings: true, onlinePayments: true, assistant: false, documentUploads: true });

  // A client that only knows products and AI prices (the older settings page) leaves the rest as it was.
  const older = { products: (saved.body.products as P[]).map(({ name, priceInr, description, available }) => ({ name, priceInr, description, available })), aiPrices: [] };
  const again = await admin("PUT", "/v1/admin/settings", older, { "if-match": saved.headers.get("etag") ?? "" });
  assert.equal(again.status, 200);
  assert.deepEqual([again.body.cities, again.body.offers.length, again.body.products[products.length - 1].cityPrices[0].priceInr], [["Indore", "Pune"], 1, 10900]);

  const bad = await admin("PUT", "/v1/admin/settings", { ...older, offers: [{ ...offers[0], value: 95 }] }, { "if-match": again.headers.get("etag") ?? "" });
  assert.equal(bad.status, 422);
  assert.equal(bad.body.detail, "Launch offer: percent off must be a whole number from 1 to 90.");

  // Put the settings back for the other tests.
  const restored = await admin("PUT", "/v1/admin/settings", { products: start.body.products, aiPrices: start.body.aiPrices, offers: [], cities: [], announcement: null, features: start.body.features },
    { "if-match": again.headers.get("etag") ?? "" });
  assert.equal(restored.status, 200);
});

test("Pricing: bookings use the city price, the better of an offer and a coupon, the cities served and the switches", async () => {
  const admin = (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => call(method, path, "platform_admin", body, randomUUID(), extra);
  const start = await admin("GET", "/v1/admin/settings");
  type P = { name: string; cityPrices: { city: string; priceInr: number }[] };
  const products = (start.body.products as P[]).map((p) => (p.name === "Inspection + Report" ? { ...p, cityPrices: [{ city: "Pune", priceInr: 10_999 }] } : p));
  const offers = [
    { id: "LAUNCH", label: "Launch offer", code: null, kind: "PERCENT", value: 10, products: ["Inspection + Report"], cities: [], validFrom: null, validTo: null, maxUses: null, active: true },
    { id: "FRIEND", label: "Friends and family", code: "FRIEND2000", kind: "FLAT", value: 2000, products: [], cities: [], validFrom: null, validTo: null, maxUses: 1, active: true },
  ];
  let etag = start.headers.get("etag") ?? "";
  const put = async (changes: Record<string, unknown>) => {
    const res = await admin("PUT", "/v1/admin/settings", { products, aiPrices: start.body.aiPrices, offers, cities: ["Indore", "Pune"], ...changes }, { "if-match": etag });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    etag = res.headers.get("etag") ?? "";
  };
  await put({ announcement: { text: "Now inspecting in Pune.", tone: "info", active: true, startsAt: null, endsAt: null } });

  // Before sign-in: the banner, the switches, cities and prices.
  const site = await fetch(`${base}/v1/site`);
  assert.equal(site.status, 200);
  const siteBody = (await site.json()) as { announcement: unknown; cities: string[] };
  assert.deepEqual(siteBody.announcement, { text: "Now inspecting in Pune.", tone: "info" });
  assert.deepEqual(siteBody.cities, ["Indore", "Pune"]);

  const id = `cust-pricing-${randomUUID().slice(0, 6)}`;
  const cust = (method: string, path: string, body?: unknown) => call(method, path, "customer", body, randomUUID(), { "x-actor-id": id });
  const property = async (city: string) => (await cust("POST", "/v1/properties", { sourceMode: "address", source: `Flat 9, Price Lane, ${city}`, propertyType: "Apartment", intent: "Considering purchase", city, consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } })).body.id as string;
  const pune = await property("Pune");

  const q = await cust("GET", `/v1/properties/${pune}/quote?product=${encodeURIComponent("Inspection + Report")}`);
  assert.deepEqual([q.body.listPriceInr, q.body.discountInr, q.body.priceInr, q.body.offer?.label], [10_999, 1_100, 9_899, "Launch offer"]);
  const withCode = await cust("GET", `/v1/properties/${pune}/quote?product=${encodeURIComponent("Inspection + Report")}&coupon=friend2000`);
  assert.deepEqual([withCode.body.priceInr, withCode.body.offer?.code, withCode.body.couponProblem], [8_999, "FRIEND2000", null]);

  const bad = await cust("POST", `/v1/properties/${pune}/inspection-requests`, { product: "Inspection + Report", coupon: "NOPE", acceptPolicies: true });
  assert.equal(bad.status, 422);
  assert.match(bad.body.detail, /This code is not valid\. Remove it to book at ₹9,899\./);
  const booked = await cust("POST", `/v1/properties/${pune}/inspection-requests`, { product: "Inspection + Report", coupon: "FRIEND2000", acceptPolicies: true });
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  assert.deepEqual([booked.body.priceInr, booked.body.listPriceInr, booked.body.discountInr, booked.body.offer], [8_999, 10_999, 2_000, "Friends and family"]);
  const job = (await call("GET", `/v1/ops/jobs/${booked.body.id}`, "operations")).body;
  assert.deepEqual(job.offer, { id: "FRIEND", label: "Friends and family", code: "FRIEND2000" });

  // The coupon had one use; the next booking falls back to the launch offer.
  const indore = await property("Indore");
  const used = await cust("GET", `/v1/properties/${indore}/quote?product=${encodeURIComponent("Inspection + Report")}&coupon=FRIEND2000`);
  assert.deepEqual([used.body.priceInr, used.body.couponProblem], [8_099, "This code has been used up."]);

  // A city not served cannot book; a switched-off feature is refused by the API.
  const nagpur = await property("Nagpur");
  const notServed = await cust("POST", `/v1/properties/${nagpur}/inspection-requests`, { product: "Digital Review", acceptPolicies: true });
  assert.deepEqual([notServed.status, notServed.body.detail], [422, "We do not inspect in Nagpur yet. We currently serve Indore, Pune."]);
  await put({ features: { bookings: false, assistant: false, documentUploads: false } });
  const paused = await cust("POST", `/v1/properties/${indore}/inspection-requests`, { product: "Digital Review", acceptPolicies: true });
  assert.deepEqual([paused.status, paused.body.detail], [503, "New bookings are paused for now. Please try again later."]);
  assert.equal((await cust("POST", `/v1/properties/${indore}/assistant`, { question: "Is the roof fine?" })).status, 503);
  assert.equal((await cust("POST", `/v1/properties/${indore}/documents/uploads`, { type: "Sale deed", fileName: "d.pdf", contentType: "application/pdf", sizeBytes: 10, sha256: "a".repeat(64) })).status, 503);

  // Put the settings back for the other tests.
  await put({ offers: [], cities: [], announcement: null, products: start.body.products, features: start.body.features });
});

test("the published report downloads as a PDF with the workspace's access rules", async () => {
  const res = await fetch(`${base}/v1/properties/PI-IND-2026-000184/report.pdf`, { headers: { "x-actor-role": "customer", "x-actor-id": "test-customer" } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/pdf");
  assert.match(res.headers.get("content-disposition") ?? "", /attachment; filename="Property-Health-Report-PI-IND-2026-000184\.pdf"/);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.equal(bytes.subarray(0, 8).toString("latin1"), "%PDF-1.4");
  assert.ok(bytes.toString("latin1").includes("SAMPLE DATA"));
  assert.equal((await call("GET", "/v1/properties/PI-NOT-THERE/report.pdf", "customer")).status, 404);
});

test("cost library: editors read it, admins keep it, ranges must be real ranges, retired items stay", async () => {
  const list = await call("GET", "/v1/admin/cost-library", "qa");
  assert.equal(list.status, 200);
  assert.ok(list.body.items.length >= 8, "sample starter items");
  assert.ok(list.body.items.every((i: { confidence: string }) => i.confidence === "LOW"), "starter items are low confidence");
  assert.equal((await call("GET", "/v1/admin/cost-library", "customer")).status, 403);

  const item = { title: "Socket replacement", system: "Electrical", unit: "point", minPerUnit: 400, maxPerUnit: 900, cities: ["Indore"], assumptions: "standard modular fitting and testing", exclusions: "rewiring", confidence: "MEDIUM", source: "3 vendor quotes, Indore, Nov 2026", active: true };
  assert.equal((await call("POST", "/v1/admin/cost-library", "qa", item)).status, 403, "only platform admins change it");
  const single = await call("POST", "/v1/admin/cost-library", "platform_admin", { ...item, maxPerUnit: 400 });
  assert.equal(single.status, 422);
  assert.match(single.body.detail, /range, not one figure/);
  const made = await call("POST", "/v1/admin/cost-library", "platform_admin", item);
  assert.equal(made.status, 201);
  assert.equal(made.body.version, 1);

  const retire = (version: string) => call("PUT", `/v1/admin/cost-library/${made.body.id}`, "platform_admin", { ...item, active: false }, randomUUID(), { "if-match": version });
  assert.equal((await retire('"9"')).status, 412);
  const retired = await retire('"1"');
  assert.equal(retired.status, 200);
  assert.equal(retired.body.active, false);
  const again = await call("GET", "/v1/admin/cost-library", "qa");
  assert.equal(again.body.items.find((i: { id: string }) => i.id === made.body.id).active, false, "retired, not deleted");
});
