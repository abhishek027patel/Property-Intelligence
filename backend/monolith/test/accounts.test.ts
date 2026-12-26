import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, memoryStores } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { ACCOUNT_RULES } from "../src/domain/accounts.ts";
import { createAccounts } from "../src/modules/accounts/accounts-module.ts";
import { privacyRouter } from "../src/modules/privacy/privacy-module.ts";
import { DRAFT_POLICIES } from "../src/domain/privacy.ts";
import { createIntegrations, type Notification } from "../src/platform/integrations.ts";

process.env.NODE_ENV = "test";
const config = (enabled: boolean): Config => ({
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header", oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null }, corsOrigins: [], seedSampleData: false,
  llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-accounts-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: true },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null }, customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
  accounts: { enabled, rules: ACCOUNT_RULES },
});

const DAY = 86_400_000;
const mails: Notification[] = [];
let mailWorks = true, clock = Date.parse("2027-01-01T06:00:00Z");
const stores = memoryStores(), integrations = createIntegrations(config(true));
const email = { send: async (n: Notification) => { if (!mailWorks) throw new Error("mail server away"); mails.push(n); } };
/** The same parts as in app.ts, with a clock that the test moves. */
const accounts = createAccounts({
  rules: ACCOUNT_RULES, accounts: stores.accounts, archive: stores.archive, requests: stores.deletionRequests, jobs: stores.opsJobs, properties: stores.properties, payments: stores.payments, audit: stores.audit,
  email, customerAppUrl: "http://localhost:3000", now: () => new Date(clock), paidUntil: async (id) => (id === "c-paid" ? "2030-01-01T00:00:00.000Z" : null),
});
privacyRouter({ accounts, consents: stores.consents, requests: stores.deletionRequests, policies: async () => DRAFT_POLICIES, properties: stores.properties, jobs: stores.opsJobs, cases: stores.cases, documents: stores.documents, payments: stores.payments, storage: integrations.storage });

let server: Server, base = "";
before(async () => {
  server = createApp(config(true), stores, { ...integrations, email }).app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, role: string, id: string, body?: unknown, at = base) {
  const res = await fetch(at + path, { method, headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": id, "idempotency-key": randomUUID() }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, body: (await res.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}
async function days(n: number) {
  for (let i = 0; i < n; i++) { clock += DAY; await accounts.sweep(); await accounts.sendWaiting(); }
}
const state = async (id: string) => (await stores.accounts.get(id))!.data;
const told = (id: string) => mails.filter((m) => m.to === `${id}@example.test`).map((m) => m.template);

async function customer(id: string, job: object = {}) {
  await stores.properties.save(`P-${id}`, { id: `P-${id}`, title: "Flat", location: "Indore", type: "Apartment", source: `12 Lake Road, ${id}`, sourceMode: "address", intent: "Buying", bedrooms: null, area: null, createdBy: id, createdAt: "2026-12-01T00:00:00Z", consentAcceptedAt: "2026-12-01T00:00:00Z" }, 0);
  await stores.opsJobs.save(`J-${id}`, {
    id: `J-${id}`, propertyId: `P-${id}`, propertyTitle: "Flat", city: "Indore", product: "Property Health Report", priceInr: 8999, status: "DELIVERED", payment: "PAID", requestedAt: "2026-12-01T00:00:00Z", scheduledAt: null,
    customerId: id, customerName: `Name of ${id}`, customerEmail: `${id}@example.test`, customerPhone: "+919800000000", customerNotes: "", internalNotes: "", ...job,
  } as never, 0);
  await stores.payments.save(`PAY-${id}`, { id: `PAY-${id}`, jobId: `J-${id}`, kind: "PAYMENT", amountInr: 8999, method: "UPI", reference: "x", note: "", recordedAt: "2026-12-02T00:00:00Z", recordedBy: "ops" }, 0);
}

test("an unused account: warned, deactivated, a year later warned and deleted, then erased from the archive", async () => {
  await customer("c-1"); await customer("c-back"); await customer("c-paid"); await customer("c-open", { status: "SCHEDULED" });
  await days(1);
  assert.equal((await state("c-1")).state, "ACTIVE");
  await days(90);
  assert.deepEqual(told("c-1"), ["account-deactivation-warning", "account-deactivation-warning", "account-deactivated"]);
  assert.equal((await state("c-1")).state, "DEACTIVATED");
  assert.match((await state("c-open")).problem!, /still open/);
  assert.match((await state("c-paid")).problem!, /paid plan/);
  assert.deepEqual([told("c-open"), told("c-paid")], [[], []], "nobody is warned of what will not happen");

  await accounts.seen({ id: "c-back", name: "Back", email: null });
  assert.equal((await state("c-back")).state, "ACTIVE");

  mailWorks = false;
  await days(400);
  assert.equal((await state("c-1")).state, "DEACTIVATED", "not deleted while its warnings cannot be sent");
  assert.match((await state("c-1")).problem!, /could not be sent/);
  assert.equal((await stores.properties.get("P-c-1"))!.data.createdBy, "c-1");
  mailWorks = true;
  await days(31);
  assert.deepEqual(told("c-1").slice(3), ["account-deletion-warning", "account-deletion-warning", "account-deletion-warning", "account-deleted"]);
  const gone = await state("c-1");
  assert.deepEqual([gone.state, gone.name, gone.email], ["DELETED", "Deleted customer", null]);
  assert.equal((await stores.opsJobs.get("J-c-1"))!.data.customerName, "Deleted customer");
  const [request] = await stores.deletionRequests.find({ customerId: "c-1" });
  assert.deepEqual([request!.data.status, request!.data.source, request!.data.closedBy], ["COMPLETED", "INACTIVITY", "Automatic"]);

  const id = `ARC-${request!.id}`, locked = (await stores.archive.get(id))!.data;
  assert.deepEqual([locked.details!.name, locked.details!.properties[0]!.address, locked.billing!.payments[0]!.amountInr], ["Name of c-1", "12 Lake Road, c-1", 8999]);
  await days(366);
  const later = (await stores.archive.get(id))!.data;
  assert.equal(later.details, null);
  assert.equal(later.billing!.contacts[0]!.name, "Name of c-1", "the bill still names who paid");
  clock = Date.parse("2035-04-02T00:00:00Z");
  await accounts.sweep();
  assert.deepEqual([(await stores.archive.get(id))!.data.billing, (await stores.archive.get(id))!.data.status], [null, "ERASED"]);
});

test("a deletion that stopped half-way is finished, and nobody is deleted twice", async () => {
  clock = Date.now();
  await customer("c-half");
  const t = new Date(clock).toISOString();
  await accounts.seen({ id: "c-half", name: "Half", email: "c-half@example.test" });
  const row = (await stores.accounts.get("c-half"))!;
  await stores.accounts.save("c-half", { ...row.data, state: "DELETING", deactivatedAt: t, sendingSince: t }, row.version);
  await accounts.sweep();
  assert.equal((await state("c-half")).state, "DELETING", "another copy may be at it");
  clock += 2 * 3_600_000;
  await accounts.sweep();
  assert.equal((await state("c-half")).state, "DELETED");
  assert.equal((await stores.deletionRequests.find({ customerId: "c-half" })).length, 1);
  const again = (await stores.accounts.get("c-half"))!;
  await stores.accounts.save("c-half", { ...again.data, state: "DELETING", sendingSince: null }, again.version);
  await accounts.sweep();
  assert.deepEqual([(await state("c-half")).state, (await stores.deletionRequests.find({ customerId: "c-half" })).length], ["DELETED", 1]);
});

test("over the API: a request is confirmed, the archive opens only for a security admin with a reason", async () => {
  await customer("c-asks");
  await call("GET", "/v1/me/privacy", "customer", "c-asks");
  const mine = await call("POST", "/v1/me/deletion-request", "customer", "c-asks", { reason: "" });
  assert.equal(mine.status, 201);
  assert.deepEqual((await call("GET", "/v1/me/privacy", "customer", "c-asks")).body.kept, { archiveDays: 365, billingYears: 8 });
  assert.deepEqual((await state("c-asks")).notices, ["DELETION_REQUESTED"]);
  assert.equal((await call("POST", `/v1/admin/privacy/requests/${mine.body.id}/complete`, "security_admin", "s-1")).status, 200);

  const list = await call("GET", "/v1/admin/privacy/archive", "security_admin", "s-1");
  const item = (list.body as unknown as { id: string; requestId: string }[]).find((x) => x.requestId === mine.body.id)!;
  assert.ok(!JSON.stringify(list.body).includes("Name of"));
  const open = (role: string, body: object) => call("POST", `/v1/admin/privacy/archive/${item.id}/open`, role, "s-1", body);
  assert.equal((await open("platform_admin", { reason: "Tax office asked for it" })).status, 403);
  assert.equal((await open("security_admin", { reason: "look" })).status, 400);
  const seen = await open("security_admin", { reason: "Tax office asked for it" });
  assert.equal(seen.body.details.bookings[0].name, "Name of c-asks");
  assert.deepEqual([seen.body.views.length, seen.body.views[0].reason], [1, "Tax office asked for it"]);
  const audit = (await call("GET", `/v1/admin/audit?entityId=${item.id}`, "security_admin", "s-1")).body as unknown as { action: string }[];
  assert.ok(audit.some((a) => a.action === "Locked archive opened"));
  assert.equal((await call("GET", "/v1/admin/accounts", "platform_admin", "a-1")).body.enabled, true);
  assert.equal((await call("GET", "/v1/admin/accounts", "operations", "o-1")).status, 403);
});

test("switched off, nothing is recorded and the page says so", async () => {
  const own = memoryStores(), built = createApp(config(false), own, integrations), s = built.app.listen(0);
  await new Promise((resolve) => s.once("listening", resolve));
  const at = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  assert.equal(built.accounts, null);
  const mine = await call("GET", "/v1/me/privacy", "customer", "c-9", undefined, at);
  assert.equal(mine.body.kept, undefined);
  assert.deepEqual((await call("GET", "/v1/admin/accounts", "platform_admin", "a-1", undefined, at)).body, { enabled: false, emailConnected: false, rules: null, accounts: [] });
  assert.equal((await own.accounts.list()).length, 0);
  s.close();
});
