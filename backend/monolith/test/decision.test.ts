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
import type { PropertyWorkspace } from "../src/domain/property.ts";
import { emptyDecisionInputs } from "../src/domain/decision.ts";

process.env.NODE_ENV = "test";

const config: Config = {
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: true, llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-decision-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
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
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

test("owners enter purchase figures; the decision and the workspace's cost views use them; export and deletion include them", async () => {
  const owner = "cust-decision";
  const created = await call("POST", "/v1/properties", "customer", owner, { sourceMode: "address", source: `Flat ${randomUUID().slice(0, 6)}, Lake View`, propertyType: "Apartment", intent: "Considering purchase", city: "Pune", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const propertyId = created.body.id as string;
  assert.equal((await call("GET", `/v1/properties/${propertyId}/decision`, "customer", owner)).status, 409, "no report yet");

  const sample = (await stores.workspaces.get("PI-IND-2026-000184"))!.data;
  const real: PropertyWorkspace = { ...sample, isSample: false, property: { ...sample.property, id: propertyId }, records: { ...sample.records, costs: { ...sample.records.costs, ownership: [], negotiation: { ...sample.records.costs.negotiation, askingPrice: null, comparableCount: null, comparableRange: null, indicativeRange: null } } } };
  await stores.workspaces.save(propertyId, real, 0);

  const first = await call("GET", `/v1/properties/${propertyId}/decision`, "customer", owner);
  assert.equal(first.status, 200);
  assert.equal(first.body.inputs, null);
  assert.equal(first.body.decision.cashNow, null);
  assert.equal(first.body.decision.negotiation.status, "NEED_PRICE");
  assert.ok(first.body.decision.unknowns.some((u: string) => /missing|not received/i.test(u)), "the property's current missing documents count as unknowns");

  const inputs = { ...emptyDecisionInputs(), askingPrice: 90_00_000, stampDutyPercent: 6, registrationInr: 30_000, maintenancePerMonthInr: 4_000 };
  assert.equal((await call("PUT", `/v1/properties/${propertyId}/decision/inputs`, "customer", "someone-else", inputs)).status, 404, "only the owner");
  assert.equal((await call("PUT", `/v1/properties/${propertyId}/decision/inputs`, "customer", owner, { ...inputs, comparables: [{ price: 1, areaSqft: null, date: "2999-01-01", source: "x" }] })).status, 422);
  assert.equal((await call("PUT", `/v1/properties/${propertyId}/decision/inputs`, "customer", owner, { ...inputs, loan: { amountInr: 99_00_000, annualRatePercent: 9, years: 20 } })).status, 422);
  const saved = await call("PUT", `/v1/properties/${propertyId}/decision/inputs`, "customer", owner, inputs);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.ok(saved.body.decision.cashNow.min >= 90_00_000 + 5_40_000 + 30_000);
  assert.equal(saved.body.decision.record.inputs[0].label, "Asking price");

  const ws = await call("GET", `/v1/properties/${propertyId}/workspace`, "customer", owner);
  assert.equal(ws.body.records.costs.negotiation.askingPrice, 90_00_000);
  assert.ok(ws.body.records.costs.ownership.some((o: { label: string }) => o.label === "Stamp duty"));
  assert.equal(ws.headers.get("cache-control"), "private, no-store");
  const staffView = await call("GET", `/v1/properties/${propertyId}/workspace`, "qa", "staff-qa");
  assert.equal(staffView.status, 200);
  assert.equal(staffView.body.records.costs.negotiation.askingPrice, null, "staff do not see the buyer's figures");

  assert.equal((await call("PUT", "/v1/properties/PI-IND-2026-000184/decision/inputs", "customer", owner, inputs)).status, 403, "the sample is read-only");
  const sampleView = await call("GET", "/v1/properties/PI-IND-2026-000184/decision", "customer", owner);
  assert.equal(sampleView.status, 200);
  assert.equal(sampleView.body.decision.negotiation.status, "AVAILABLE");

  const exported = await call("POST", "/v1/me/data-export", "customer", owner);
  assert.equal(exported.body.purchaseFigures.length, 1);
  assert.equal(exported.body.purchaseFigures[0].inputs.askingPrice, 90_00_000);

  const events = (stores.outbox as unknown as { events: { event: { eventType: string } }[] }).events.map((e) => e.event).filter((e) => e.eventType === "DecisionInputsSaved");
  assert.ok(events.length > 0);
  assert.ok(!JSON.stringify(events).includes("9000000"), "events never carry the figures");
});
