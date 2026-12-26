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
import { OidcVerifier } from "../src/modules/identity/oidc.ts";
import { fakeIssuer } from "./helpers/fake-issuer.ts";
import type { SharedPassportView } from "../src/domain/passport-sharing.ts";

process.env.NODE_ENV = "test";

const config: Config = {
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [], seedSampleData: true, llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-sharing-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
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

async function propertyWithReport(owner: string) {
  const created = await call("POST", "/v1/properties", "customer", owner, { sourceMode: "address", source: `Flat ${randomUUID().slice(0, 6)}, Lake View`, propertyType: "Apartment", intent: "Considering purchase", city: "Pune", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const propertyId = created.body.id as string;
  const sample = (await stores.workspaces.get("PI-IND-2026-000184"))!.data;
  const real: PropertyWorkspace = { ...sample, isSample: false, property: { ...sample.property, id: propertyId } };
  await stores.workspaces.save(propertyId, real, 0);
  return { propertyId, real };
}

const tokenOf = (url: string) => url.split("/shared/passport/")[1] ?? "";

test("owners share a Passport by link, see each view, and withdraw it; the recipient sees only allowed fields", async () => {
  const owner = "cust-share";
  const { propertyId, real } = await propertyWithReport(owner);
  await call("PUT", `/v1/properties/${propertyId}/decision/inputs`, "customer", owner, { askingPrice: 87_65_432, agreedPrice: null, areaSqft: null, stampDutyPercent: null, registrationInr: null, brokeragePercent: null, legalFeesInr: null, societyChargesInr: null, interiors: null, furniture: null, loan: null, insurancePerYearInr: null, maintenancePerMonthInr: null, comparables: [] });

  const input = { recipientName: "Anita Rao", relationship: "Lender", scope: "PASSPORT_AND_REPORT", includeDocuments: false, days: 7, consent: true };
  assert.equal((await call("POST", `/v1/properties/${propertyId}/passport/shares`, "customer", "not-the-owner", input)).status, 404);
  assert.equal((await call("POST", `/v1/properties/${propertyId}/passport/shares`, "customer", owner, { ...input, consent: false })).status, 422);
  assert.equal((await call("POST", `/v1/properties/${propertyId}/passport/shares`, "customer", owner, { ...input, days: 365 })).status, 422);
  const made = await call("POST", `/v1/properties/${propertyId}/passport/shares`, "customer", owner, input);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.ok(!("tokenHash" in made.body.share));
  const token = tokenOf(made.body.url);
  assert.equal(token.length, 43);
  const stored = (await stores.passportShares.get(made.body.share.id))!.data;
  assert.ok(!JSON.stringify(stored).includes(token), "the secret is not stored");

  const opened = await fetch(`${base}/v1/shared/passport/${token}`);
  assert.equal(opened.status, 200);
  assert.equal(opened.headers.get("referrer-policy"), "no-referrer");
  assert.match(opened.headers.get("x-robots-tag") ?? "", /noindex/);
  const view = (await opened.json()) as SharedPassportView;
  const text = JSON.stringify(view);
  assert.equal(view.recipientName, "Anita Rao");
  assert.equal(view.report?.findings.length, real.report.findings.length);
  assert.equal(view.documents, null);
  assert.ok(!text.includes("8765432"), "no purchase figures");
  assert.ok(!text.includes(owner), "no owner id");
  assert.ok(!text.includes('"evidence"'), "no evidence items");

  const list = await call("GET", `/v1/properties/${propertyId}/passport/shares`, "customer", owner);
  assert.equal(list.body[0].viewCount, 1);
  assert.equal(list.body[0].views.length, 1);
  assert.equal(list.body[0].shareStatus, "ACTIVE");

  assert.equal((await fetch(`${base}/v1/shared/passport/${"x".repeat(43)}`)).status, 404);
  assert.equal((await fetch(`${base}/v1/shared/passport/short`)).status, 404);
  const revoked = await call("POST", `/v1/properties/${propertyId}/passport/shares/${made.body.share.id}/revoke`, "customer", owner);
  assert.equal(revoked.body.shareStatus, "REVOKED");
  assert.equal((await fetch(`${base}/v1/shared/passport/${token}`)).status, 410);

  const events = (stores.outbox as unknown as { events: { event: { eventType: string; payload?: unknown } }[] }).events.map((e) => e.event).filter((e) => e.eventType.startsWith("PassportShare"));
  assert.ok(events.length >= 3);
  assert.ok(!JSON.stringify(events).includes("Anita") && !JSON.stringify(events).includes(token), "events carry no names or secrets");

  const exported = await call("POST", "/v1/me/data-export", "customer", owner);
  assert.equal(exported.body.passportLinks.length, 1);
});

test("owners ask for corrections; staff decide; an accepted correction shows on the record", async () => {
  const owner = "cust-correct";
  const { propertyId, real } = await propertyWithReport(owner);
  const event = real.records.passport[0];
  assert.ok(event);
  const asked = await call("POST", `/v1/properties/${propertyId}/passport/corrections`, "customer", owner, { eventId: event.id, text: "The date is wrong: the work was finished in March 2024.", documentIds: [] });
  assert.equal(asked.status, 201, JSON.stringify(asked.body));
  assert.equal((await call("POST", `/v1/properties/${propertyId}/passport/corrections`, "customer", owner, { eventId: event.id, text: "Asking again about the same record.", documentIds: [] })).status, 422, "one open request per record");
  assert.equal((await call("POST", `/v1/admin/passport/corrections/${asked.body.id}/decision`, "customer", owner, { decision: "ACCEPTED", note: "Date corrected to March 2024." })).status, 403);
  const queue = await call("GET", "/v1/admin/passport/corrections", "qa", "staff-qa");
  assert.ok(queue.body.some((c: { id: string }) => c.id === asked.body.id));
  assert.equal((await call("POST", `/v1/admin/passport/corrections/${asked.body.id}/decision`, "qa", "staff-qa", { decision: "ACCEPTED", note: "short" })).status, 422);
  const decided = await call("POST", `/v1/admin/passport/corrections/${asked.body.id}/decision`, "qa", "staff-qa", { decision: "ACCEPTED", note: "Completion date corrected to March 2024, per the contractor's invoice." });
  assert.equal(decided.status, 200);
  const ws = await call("GET", `/v1/properties/${propertyId}/workspace`, "customer", owner);
  const e = ws.body.records.passport.find((x: { id: string }) => x.id === event.id);
  assert.equal(e.title, event.title, "the original record is kept");
  assert.match(e.corrections[0].text, /March 2024/);
  const mine = await call("GET", `/v1/properties/${propertyId}/passport/corrections`, "customer", owner);
  assert.equal(mine.body[0].status, "ACCEPTED");
});

test("with real sign-in on, a shared link opens without an account and everything else needs one", async () => {
  const owner = "cust-real-sign-in";
  const { propertyId } = await propertyWithReport(owner);
  const made = await call("POST", `/v1/properties/${propertyId}/passport/shares`, "customer", owner, { recipientName: "Bank", relationship: "Lender", scope: "PASSPORT", includeDocuments: false, days: 7, consent: true });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const issuer = "http://kc.test/realms/pi-customers", kc = fakeIssuer(issuer);
  const { app } = createApp({ ...config, authMode: "oidc", oidc: { ...config.oidc, customerIssuer: issuer } }, stores, createIntegrations(config), { verifiers: { staff: null, customer: new OidcVerifier({ issuer, audience: "pi-api", fetcher: kc.fetcher }) } });
  const srv = app.listen(0);
  try {
    await new Promise((resolve) => srv.once("listening", resolve));
    const at = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1`;
    assert.equal((await fetch(`${at}/shared/passport/${tokenOf(made.body.url)}`)).status, 200);
    assert.equal((await fetch(`${at}/shared/passport/${"x".repeat(43)}`)).status, 404);
    assert.equal((await fetch(`${at}/properties/${propertyId}/passport/shares`)).status, 401);
    assert.equal((await fetch(`${at}/properties/${propertyId}`)).status, 401);
  } finally {
    srv.close();
  }
});
