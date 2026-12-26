import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ACCOUNT_RULES, type Account, type ArchivedPerson } from "../../../monolith/src/domain/accounts.ts";
import { staffAccounts } from "../../../monolith/src/modules/accounts/account-kinds.ts";
import { createAccounts } from "../../../monolith/src/modules/accounts/accounts-module.ts";
import type { Notification } from "../../../monolith/src/platform/integrations.ts";
import { peers } from "../../../monolith/src/platform/service-kit.ts";
import { MemoryStaffDirectory } from "../../../monolith/src/platform/staff-directory.ts";
import { MemoryOutbox, MemoryStore } from "../../../monolith/src/platform/store.ts";
import { createApp, retrySignIns } from "../src/app.ts";
import { accountSource, PEERS, remoteAudit, vendorKind, type WaitingEntry } from "../src/peers.ts";

process.env.NODE_ENV = "test";
const TOKEN = "between-services", DAY = 86_400_000;
const listen = (s: Server) => new Promise<string>((resolve) => s.listen(0, () => resolve(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- answers of many shapes, checked field by field

/* The other services, as far as this one asks them. */
const material = (requestId: string) => ({ requestId, name: "Asha Rao", email: null, bookings: [{ jobId: "J1", name: "Asha Rao", email: "asha@example.test", phone: null, accessContact: "" }], properties: [{ id: "P1", address: "12 Lake Road" }], payments: [] });
const asked: { path: string; body: Json }[] = [];
let holds: string[] = [], dormant: string | null = null, gatewayAway = false, done = false;
function answerTo(path: string, body: Json): unknown {
  switch (path) {
    case "/internal/accounts/owners": return { ids: ["c-1", "c-2"] };
    case "/internal/customers": return { customers: [{ id: "c-1", name: "Asha Rao", email: "asha@example.test" }] };
    case "/internal/vendors": return { people: [{ id: "v-1", name: "Ravi", email: "ravi@example.test", off: dormant !== null }] };
    case "/internal/vendors/dormant": { dormant = body.since; return { done: true }; }
    case "/internal/accounts/holds": return { holds: body.id === "vendor:v-1" && body.deleting ? ["The warranty for VP-1 runs until 2099-01-01."] : [] };
    case "/internal/deletions/prepare": return done ? { done: true } : { done: false, requestId: "DEL-0000ABCD", holds, material: material("DEL-0000ABCD") };
    case "/internal/deletions/carry-out": { done = true; return { holds: [] }; }
    case "/internal/deletions/sign-ins-left": return { left: [{ requestId: "DEL-0000ABCD", id: "c-1", audience: "customer", again: false, closedAt: "2099-01-01" }, { requestId: "DEL-0000ABCE", id: "vendor:v-9", audience: "vendor", again: true, closedAt: "2099-01-01" }] };
    case "/internal/deletions/sign-in-removed": return { done: true };
    case "/internal/audit": return gatewayAway ? null : { recorded: true };
    default: return null;
  }
}
const others = createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const p of req) parts.push(p as Buffer);
  const path = req.url!, body = parts.length ? JSON.parse(Buffer.concat(parts).toString()) : null;
  assert.equal(req.headers["x-internal-token"], TOKEN);
  asked.push({ path, body });
  const answer = answerTo(path, body);
  res.writeHead(answer ? 200 : 500, { "content-type": "application/json" }).end(JSON.stringify(answer ?? {}));
});

const outbox = new MemoryOutbox(), stores = { accounts: new MemoryStore<Account>(outbox), archive: new MemoryStore<ArchivedPerson>(outbox) }, waiting = new MemoryStore<WaitingEntry>(outbox);
const mails: Notification[] = [], signedOut: string[] = [];
const directory = new MemoryStaffDirectory([{ id: "s-1", email: "s-1@example.test", firstName: "Meera", lastName: "", roles: ["operations"], enabled: true, invitePending: false, createdAt: null }]);
let clock = Date.parse("2027-01-01T06:00:00Z"), base = "", server: Server, accounts: ReturnType<typeof createAccounts>, audit: ReturnType<typeof remoteAudit>, documents: ReturnType<typeof peers<(typeof PEERS)[number]>>["documents"];
const signIns = { customer: { remove: async (id: string) => { if (id === "c-stuck") throw new Error("Keycloak away"); signedOut.push(id); } } };

before(async () => {
  const url = await listen(others), ask = peers(PEERS, { inspection: url, documents: url, gateway: url }, TOKEN);
  documents = ask.documents;
  audit = remoteAudit(ask.gateway, waiting);
  accounts = createAccounts({
    ...stores, rules: ACCOUNT_RULES, audit, email: { send: async (n) => { mails.push(n); } }, now: () => new Date(clock),
    appUrls: { customer: "http://c", vendor: "http://v", staff: "http://s" }, kinds: [vendorKind(ask.documents), staffAccounts(directory)],
  });
  accounts.connect(accountSource(ask.documents, ask.inspection, () => accounts));
  server = createServer(createApp({ internalToken: TOKEN, stores, accounts, emailConnected: true, signIns, documents: ask.documents }));
  base = await listen(server);
});
after(() => { server.close(); others.close(); });

async function call(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, headers: res.headers, body: (await res.json()) as Json };
}
const internal = (path: string, body: unknown, token = TOKEN) => call("POST", `/internal/${path}`, { "x-internal-token": token }, body);
const as = (role: string) => ({ "x-actor-id": `${role}-1`, "x-actor-role": role, "x-actor-name": role });
const days = async (n: number) => { for (let i = 0; i < n; i++) { clock += DAY; await accounts.sweep(); await accounts.sendWaiting(); } };
const state = async (id: string) => (await stores.accounts.get(id))!.data;

test("the other services' people are warned, closed and deleted; what must be kept is put away first", async () => {
  await days(92);
  assert.deepEqual([(await state("c-1")).state, (await state("vendor:v-1")).state, (await state("staff:s-1")).state], ["DEACTIVATED", "DEACTIVATED", "DEACTIVATED"]);
  assert.match((await state("c-2")).problem!, /No e-mail address/);
  assert.ok(dormant);
  assert.equal((await directory.list())[0]!.enabled, false);
  assert.ok(asked.filter((a) => a.path === "/internal/audit").some((a) => a.body.action === "Staff account locked: not used" && a.body.entityId === "s-1"));

  holds = ["Job J1 is still open."];
  asked.length = 0;
  await days(350);
  for (let i = 0; i < 20 && !(await state("c-1")).problem; i++) await days(1);
  assert.match((await state("c-1")).problem!, /J1 is still open/, "opened between the check and the deletion");
  await days(5);
  assert.match((await state("vendor:v-1")).problem!, /warranty/);
  assert.ok(!asked.some((a) => a.path.endsWith("/carry-out")));
  holds = [];
  await days(31);
  assert.equal((await state("c-1")).state, "DELETED");
  assert.equal(mails.at(-1)!.template, "account-deleted");
  assert.equal((await stores.archive.get("ARC-DEL-0000ABCD"))!.data.details!.properties[0]!.address, "12 Lake Road");
});

test("a visit opens a vendor's account again", async () => {
  assert.equal((await internal("visits", { id: "v-1", name: "Ravi", email: null, roles: ["vendor"] })).status, 200);
  for (let i = 0; i < 50 && dormant; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(dormant, null);
  assert.equal((await state("vendor:v-1")).state, "ACTIVE");
});

test("only other services come in, and only a security admin opens the archive, with a reason", async () => {
  assert.equal((await internal("visits", {}, "wrong")).status, 403);
  assert.equal((await internal("archive", { id: "c-1", material: { requestId: "x" } })).status, 400);
  assert.equal((await call("GET", "/v1/admin/privacy/archive", as("platform_admin"))).status, 403);
  assert.ok(!JSON.stringify((await call("GET", "/v1/admin/privacy/archive", as("security_admin"))).body).includes("Asha"));
  const open = await call("POST", "/v1/admin/privacy/archive/ARC-DEL-0000ABCD/open", as("security_admin"), { reason: "The tax office asked" });
  assert.equal(open.body.details.name, "Asha Rao");
  assert.equal(JSON.parse(Buffer.from(open.headers.get("x-audit-detail")!, "base64url").toString()).action, "Locked archive opened");
});

test("sign-ins: removed at the end, tried again later, never one that is used again", async () => {
  assert.deepEqual((await internal("deletions/finished", { id: "c-5", audience: "customer" })).body, { connected: true, removed: true, problem: null });
  assert.deepEqual((await internal("sign-ins/remove", { id: "c-stuck", audience: "customer", again: false })).body, { connected: true, removed: false, problem: "Keycloak away" });
  assert.deepEqual((await internal("sign-ins/remove", { id: "vendor:v-1", audience: "vendor", again: false })).body, { connected: false, removed: false, problem: null });
  asked.length = 0;
  await retrySignIns({ signIns, documents, accounts });
  assert.deepEqual(asked.map((a) => a.path), ["/internal/deletions/sign-ins-left", "/internal/deletions/sign-in-removed"]);
  assert.deepEqual(signedOut, ["c-5", "c-1"]);
});

test("an audit entry waits while the gateway is away", async () => {
  gatewayAway = true;
  const entry = { id: "e-1", at: "2027-01-01T00:00:00Z", actorId: "system", actorName: "Automatic", action: "x", entityType: "customer", entityId: "c", before: null, after: null, correlationId: null };
  await audit.append(entry);
  assert.equal((await waiting.get("e-1"))!.data.sent, false);
  gatewayAway = false;
  await audit.sendWaiting();
  assert.deepEqual((await waiting.get("e-1"))!.data, { id: "e-1", entry: null, sent: true });
});

test("switched off, sign-ins are still removed and nothing else happens", async () => {
  const s = createServer(createApp({ internalToken: TOKEN, stores, accounts: null, emailConnected: false, signIns, documents })), at = await listen(s);
  const res = await fetch(`${at}/internal/deletions/finished`, { method: "POST", headers: { "content-type": "application/json", "x-internal-token": TOKEN }, body: JSON.stringify({ id: "c-6", audience: "customer" }) });
  assert.equal(((await res.json()) as Json).removed, true);
  assert.equal(((await (await fetch(`${at}/v1/admin/accounts`, { headers: as("security_admin") })).json()) as Json).enabled, false);
  s.close();
});
