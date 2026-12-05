import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, memoryStores, seedSampleData } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { createIntegrations, type LogNotifier } from "../src/platform/integrations.ts";
import type { OutboxRelay } from "../src/platform/outbox-relay.ts";

process.env.NODE_ENV = "test";

const config: Config = {
  port: 0,
  storage: "memory",
  databaseUrl: null,
  authMode: "dev-header",
  seedSampleData: true,
  llm: { provider: null, apiKey: null, model: null },
  objectStorage: { bucket: null, region: null },
  eventBroker: { brokers: null },
  paymentGateway: { provider: null },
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

type Role = "customer" | "inspector" | "operations" | "qa";

async function call(method: string, path: string, role: Role, body?: unknown, key: string = randomUUID()) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": `test-${role}`, "idempotency-key": key },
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

test("workspace read model for the sample property has no numeric health score", async () => {
  const res = await call("GET", "/v1/properties/PI-IND-2026-000184/workspace", "customer");
  assert.equal(res.status, 200);
  assert.equal(res.body.property.id, "PI-IND-2026-000184");
  assert.equal(res.body.isSample, true);
  assert.equal("healthScore" in res.body.report, false);
  assert.equal(res.body.report.findings.length, 3);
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
  assert.equal((await call("POST", "/v1/ops/jobs/JOB-2045/actions", "operations", { type: "MARK_PAID" })).status, 200);
  const scheduled = await call("POST", "/v1/ops/jobs/JOB-2045/actions", "operations", { type: "SCHEDULE", inspectorId: "INS-01", scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
  assert.equal(scheduled.status, 200);
  assert.equal(scheduled.body.status, "SCHEDULED");
});

test("QA approval and delivery publish events and notify", async () => {
  const qa = (body: unknown) => call("POST", "/v1/ops/jobs/JOB-2041/actions", "qa", body);
  assert.equal((await qa({ type: "BEGIN_QA" })).status, 200);
  for (const findingId of ["F-014", "F-009", "F-021"]) {
    assert.equal((await qa({ type: "SET_QA", findingId, decision: "APPROVED", note: "" })).status, 200);
  }
  assert.equal((await qa({ type: "APPROVE" })).status, 200);
  const delivered = await call("POST", "/v1/ops/jobs/JOB-2041/actions", "operations", { type: "DELIVER" });
  assert.equal(delivered.body.status, "DELIVERED");

  await relay.drain();
  const notifier = integrations.notifier as LogNotifier;
  assert.ok(notifier.sent.some((n) => n.template === "report-ready"));
});

test("inspector submit is rejected until the inspection is complete", async () => {
  // Put the scheduled Pune job into progress, then try to submit an incomplete draft.
  assert.equal((await call("POST", "/v1/ops/jobs/JOB-2042/actions", "inspector", { type: "START" })).status, 200);
  const draft = { jobId: "JOB-2042", checkedInAt: new Date().toISOString(), results: {}, rooms: [], submittedAt: null, updatedAt: new Date().toISOString() };
  assert.equal((await call("PUT", "/v1/inspector/jobs/JOB-2042/draft", "inspector", draft)).status, 200);
  const incomplete = await call("POST", "/v1/inspector/jobs/JOB-2042/submit", "inspector");
  assert.equal(incomplete.status, 422);
  assert.ok(incomplete.body.errors.length >= 16);

  const checklist = (await call("GET", "/v1/inspector/jobs/JOB-2042/checklist", "inspector")).body as { id: string }[];
  const results = Object.fromEntries(
    checklist.map((item) => [item.id, { coverage: "ASSESSED", coverageReason: "", severity: null, observation: "", photoEvidenceIds: [], measurement: "", noEvidenceReason: "" }]),
  );
  const complete = { ...draft, results, updatedAt: new Date().toISOString() };
  assert.equal((await call("PUT", "/v1/inspector/jobs/JOB-2042/draft", "inspector", complete)).status, 200);
  const submitted = await call("POST", "/v1/inspector/jobs/JOB-2042/submit", "inspector");
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.status, "SUBMITTED");
  assert.equal((await call("PUT", "/v1/inspector/jobs/JOB-2042/draft", "inspector", complete)).status, 409, "locked after submit");
});

test("evidence upload fails clearly while storage is not configured", async () => {
  const res = await call("POST", "/v1/evidence/uploads", "inspector", {
    jobId: "JOB-2042",
    checklistItemId: "STR-01",
    fileName: "wall.jpg",
    contentType: "image/jpeg",
    sizeBytes: 1000,
    sha256: "a".repeat(64),
  });
  assert.equal(res.status, 503);
  assert.match(res.body.title, /not configured/);
});

test("assistant: sample answers work, free questions report the model is not configured", async () => {
  const sample = await call("POST", "/v1/properties/PI-IND-2026-000184/assistant", "customer", { question: "Which documents need review?" });
  assert.equal(sample.status, 200);
  assert.equal(sample.body.isSample, true);
  const free = await call("POST", "/v1/properties/PI-IND-2026-000184/assistant", "customer", { question: "Is the roof waterproof?" });
  assert.equal(free.status, 503);
  assert.ok(stores.aiLog.some((e) => e.status === "not-configured"));
});
