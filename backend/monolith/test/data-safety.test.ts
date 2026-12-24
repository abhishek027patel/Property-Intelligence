import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { DATABASE_AREAS, openDatabases, type DatabaseUrls } from "../src/platform/databases.ts";
import { createApp, memoryStores } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import type { StoredDocument } from "../src/domain/documents.ts";
import { ProblemError } from "../src/http/problem.ts";
import type { EvidenceRecord } from "../src/modules/evidence/evidence-module.ts";
import { MemoryAuditLog } from "../src/platform/audit.ts";
import { CHANGE_SAVED, trackChanges } from "../src/platform/change-context.ts";
import { newEvent } from "../src/platform/events.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import type { OutboxRelay } from "../src/platform/outbox-relay.ts";
import { S3Storage } from "../src/platform/s3-storage.ts";
import { MemoryOutbox, MemoryStore, PgOutbox, PgStore, saveTogether, type AggregateStore } from "../src/platform/store.ts";
import { clearUnfinishedUploads, UNFINISHED_DAYS } from "../src/platform/upload-cleanup.ts";

/** Audit step 5, part 2: ISS-019, ISS-020, ISS-026 and ISS-033. */

process.env.NODE_ENV = "test";
process.env.OBJECT_STORAGE_LOCAL_DIR = mkdtempSync(join(tmpdir(), "pi-safety-"));
process.env.RATE_LIMITS = "off";
const config = loadConfig();
const stores = memoryStores();
const integrations = createIntegrations(config);
let server: Server, base = "", relay: OutboxRelay;
before(async () => {
  const built = createApp(config, stores, integrations);
  relay = built.relay;
  server = built.app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, role: string, body?: unknown, actor = `safety-${role}`) {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": actor, "idempotency-key": randomUUID() }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  return { status: res.status, body: (res.headers.get("content-type") ?? "").includes("json") ? JSON.parse(text) : text };
}
const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
  const { error } = console;
  console.error = () => {};
  try { return await run(); } finally { console.error = error; }
};
const addHome = async (source: string, owner = "owner-1") =>
  (await call("POST", "/v1/properties", "customer", { sourceMode: "address", source, propertyType: "Apartment", intent: "Considering purchase", city: "Indore", consent: { authorisedToShare: true, acceptedAt: "2026-12-16T00:00:00Z" } }, owner)).body.id as string;
const put = <T>(store: AggregateStore<T>, id: string, data: unknown) => store.save(id, { id, ...(data as object) } as T, 0);

/* ---------------- Merging (ISS-020) ---------------- */

test("a merge moves everything, and one that stops halfway is finished by the same request", async () => {
  const keep = await addHome("Flat 4, Rose Court, Vijay Nagar"), twin = await addHome("4 Rose Court near Vijay Nagar Indore");
  const at = { propertyId: twin, ownerId: "owner-1", customerId: "owner-1" };
  await put(stores.opsJobs, "JOB-M1", { ...at, propertyTitle: "x", status: "SCHEDULED", audit: [], qa: [], requestedAt: "2026-12-01" });
  await put(stores.cases, "CASE-M1", at);
  await put(stores.inspectionJobs, "JOB-M1", at);
  await put(stores.documents, "DOC-M1", { ...at, stored: true, type: "SALE_DEED" });
  await put(stores.passportEntries, "PE-M1", { ...at, status: "ACTIVE" });
  await put(stores.passportShares, "PS-M1", at);
  await put(stores.passportCorrections, "PC-M1", at);
  await put(stores.quoteRequests, "QR-M1", at);
  await put(stores.vendorProjects, "PRJ-M1", at);
  await put(stores.designs, "DES-M1", { ownerId: "owner-1", link: { propertyId: twin, consentAt: "2026-12-02" } });
  await stores.decisionInputs.save(twin, { propertyId: twin, ownerId: "owner-1", inputs: { priceInr: 1 } as never, updatedAt: "2026-12-02", status: "ACTIVE" }, 0);

  const change = stores.vendorProjects.change;
  stores.vendorProjects.change = () => { stores.vendorProjects.change = change; throw new Error("database away"); };
  const merge = () => call("POST", `/v1/admin/properties/${twin}/merge`, "operations", { into: keep });
  assert.equal((await quiet(merge)).status, 500);
  assert.equal((await stores.properties.get(twin))!.data.mergedInto ?? null, null, "not called merged while something is left");
  const real = stores.designs.change.bind(stores.designs);
  stores.designs.change = (...a) => { const c = real(...a); return { ...c, check: () => { stores.designs.change = real; throw new Error("database away"); } } as typeof c; };
  assert.equal((await quiet(merge)).status, 500, "later: jobs and documents are moved, the designs are not");
  assert.equal((await stores.documents.get("DOC-M1"))!.data.propertyId, keep);
  const done = await merge();
  assert.equal(done.status, 200, JSON.stringify(done.body));

  for (const s of ["opsJobs", "cases", "inspectionJobs", "documents", "passportEntries", "passportShares", "passportCorrections", "quoteRequests", "vendorProjects"] as const) {
    assert.equal((await (stores[s] as AggregateStore<unknown>).find({ propertyId: twin })).length, 0, `${s} left behind`);
    assert.equal((await (stores[s] as AggregateStore<unknown>).find({ propertyId: keep })).length, 1, s);
  }
  assert.deepEqual((await stores.designs.get("DES-M1"))!.data.link, { propertyId: keep, consentAt: "2026-12-02" });
  assert.equal((await stores.decisionInputs.get(keep))!.data.inputs !== null, true);
  assert.equal((await stores.decisionInputs.get(twin))!.data.inputs, null);
  assert.equal((await stores.properties.get(twin))!.data.mergedInto, keep);
  assert.equal((await merge()).status, 422, "once only");
});

/* ---------------- All or nothing (ISS-019) ---------------- */

type Row = { id: string; n: number };
async function allOrNothing(a: AggregateStore<Row>, b: AggregateStore<Row>, events: () => Promise<number>) {
  await a.save("1", { id: "1", n: 1 }, 0);
  await assert.rejects(saveTogether([a.change("1", { id: "1", n: 2 }, 1, [newEvent("X", "t", "1", {})]), b.change("9", { id: "9", n: 1 }, 5)]), (e) => e instanceof ProblemError && e.status === 409);
  assert.deepEqual([(await a.get("1"))!.data.n, await b.get("9"), await events()], [1, null, 0]);
  await saveTogether([a.change("1", { id: "1", n: 2 }, 1, [newEvent("X", "t", "1", {})]), b.change("9", { id: "9", n: 1 }, 0)]);
  assert.deepEqual([(await a.get("1"))!.version, (await b.get("9"))!.data.n, await events()], [2, 1, 1]);
}
test("records saved together: all of them or none", async () => {
  const outbox = new MemoryOutbox();
  await allOrNothing(new MemoryStore<Row>(outbox), new MemoryStore<Row>(outbox), async () => outbox.events.length);
  await assert.rejects(saveTogether([new MemoryStore<Row>(outbox).change("1", { id: "1", n: 1 }, 0), new MemoryStore<Row>(new MemoryOutbox()).change("1", { id: "1", n: 1 }, 0)]), /one database/);
});
const databaseUrl = process.env.TEST_DATABASE_URL;
test("the same on PostgreSQL, with the marker for the audit log", { skip: databaseUrl ? false : "TEST_DATABASE_URL is not set" }, async () => {
  // Its own database: the other test files run at the same time.
  const admin = new pg.Pool({ connectionString: databaseUrl });
  await admin.query("drop database if exists data_safety");
  await admin.query("create database data_safety");
  await admin.end();
  const url = Object.assign(new URL(databaseUrl!), { pathname: "/data_safety" }).toString();
  const databases = openDatabases(Object.fromEntries(DATABASE_AREAS.map((a) => [a, url])) as DatabaseUrls);
  await databases.migrate(["platform"]);
  const pool = databases.pool("platform");
  try {
    await pool.query("create schema scratch2");
    for (const t of ["a", "b"]) await pool.query(`create table scratch2.${t} (id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null)`);
    const a = new PgStore<Row>(pool, "scratch2.a"), b = new PgStore<Row>(pool, "scratch2.b");
    await allOrNothing(a, b, async () => Number((await pool.query("select count(*) as n from platform.outbox")).rows[0].n));
    await trackChanges({ actorId: "u", request: "POST /x", correlationId: null }, async () => {
      await assert.rejects(a.save("1", { id: "1", n: 3 }, 77));
      await a.save("1", { id: "1", n: 3 }, 2);
      await a.save("1", { id: "1", n: 4 }, 3);
    });
    const { rows } = await pool.query("select claimed_until > now() + interval '4 minutes' as waits, event->'payload' as payload from platform.outbox where event_type = $1", [CHANGE_SAVED]);
    assert.deepEqual(rows, [{ waits: true, payload: { actorId: "u", request: "POST /x" } }], "one per request, in the same transaction, looked at later");
    assert.equal((await new PgOutbox(pool).claim(10, 60)).some((c) => c.event.eventType === CHANGE_SAVED), false);
  } finally {
    await databases.close();
  }
});

/* ---------------- Audit log (ISS-033) ---------------- */

const markers = () => stores.outbox as MemoryOutbox;
/** As if the five minutes were over. */
const later = async () => { for (const e of markers().events) e.claimedUntil = 0; await relay.drain(); };

test("a change whose audit entry could not be written gets one later; others get no second one", async () => {
  await later();
  const log = stores.audit as MemoryAuditLog, append = log.append;
  const before = log.records.length;
  log.append = async () => { throw new Error("database away"); };
  const lost = await quiet(() => addHome("Flat 1, Silent Towers, Indore", "owner-2"));
  await new Promise((r) => setTimeout(r, 20));
  log.append = append;
  const kept = await addHome("Flat 2, Loud Towers, Indore", "owner-2");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(log.records.length, before + 1);
  await later();
  const added = log.records.slice(before);
  assert.equal(added.length, 2);
  assert.deepEqual(added.map((r) => [r.entityId, r.actorId]).sort(), [[kept, "owner-2"], [lost, "owner-2"]].sort());
  assert.match(added.find((r) => r.entityId === lost)!.action, /^POST \/v1\/properties: saved, but/);
});

test("staff who open a customer's document or property leave an entry; without one there is no document", async () => {
  const id = await addHome("Flat 3, Paper Street, Indore", "owner-3");
  const bytes = Buffer.from("%PDF-1.4 deed");
  await integrations.storage.put("properties/x/documents/DOC-R1", "application/pdf", bytes);
  await put(stores.documents, "DOC-R1", { propertyId: id, stored: true, type: "SALE_DEED", contentType: "application/pdf", objectKey: "properties/x/documents/DOC-R1" });
  const log = stores.audit as MemoryAuditLog;
  const opened = () => log.records.filter((r) => r.entityId === "DOC-R1").length;
  assert.equal((await call("GET", "/v1/documents/DOC-R1/content", "customer", undefined, "owner-3")).status, 200);
  assert.equal(opened(), 0, "their own document");
  assert.equal((await call("GET", "/v1/documents/DOC-R1/content", "operations")).body, bytes.toString());
  assert.equal(opened(), 1);
  await call("GET", `/v1/admin/properties/${id}`, "operations");
  assert.ok(log.records.some((r) => r.entityId === id && r.action === "Customer's property record opened" && r.actorId === "safety-operations"));
  const append = log.append;
  log.append = async () => { throw new Error("database away"); };
  const refused = await quiet(() => call("GET", "/v1/documents/DOC-R1/content", "operations"));
  log.append = append;
  assert.equal(refused.status, 500);
  assert.ok(!JSON.stringify(refused.body).includes("deed"));
});

/* ---------------- Uploads (ISS-026) ---------------- */

test("unfinished uploads older than seven days are deleted; finished and recent ones never", async () => {
  const now = Date.parse("2026-12-25T10:00:00.000Z");
  const old = new Date(now - (UNFINISHED_DAYS + 1) * 86_400_000).toISOString(), recent = new Date(now - 86_400_000).toISOString();
  const s = integrations.storage;
  const file = async (key: string) => { await s.put(key, "image/jpeg", Buffer.from("x")); return key; };
  const there = async (key: string) => (await s.stat(key)) !== null;
  const ev = async (id: string, status: EvidenceRecord["status"], createdAt: string, more: Partial<EvidenceRecord> = {}) => put(stores.evidence, id, { jobId: "J", status, createdAt, objectKey: await file(`jobs/J/evidence/${id}`), sizeBytes: 1, ...more });
  await ev("EV-OLD", "UPLOAD_PENDING", old);
  await ev("EV-NEW", "UPLOAD_PENDING", recent);
  await ev("EV-DONE", "STORED", old);
  const { uploadId } = await s.startMultipart("jobs/J/evidence/EV-PARTS", "image/jpeg");
  await put(stores.evidence, "EV-PARTS", { jobId: "J", status: "UPLOAD_PENDING", createdAt: old, objectKey: "jobs/J/evidence/EV-PARTS", uploadId });
  const doc = async (id: string, stored: boolean) => put<StoredDocument>(stores.documents, id, { propertyId: "none", stored, uploadedAt: old, objectKey: await file(`docs/${id}`) });
  await doc("DOC-OLD", false);
  await doc("DOC-DONE", true);
  await put(stores.partnerFiles, "PF-OLD", { vendorId: "V", stored: false, uploadedAt: old, objectKey: await file("partners/V/PF-OLD") });

  const run = () => clearUnfinishedUploads({ ...stores, storage: s }, now);
  const remove = s.delete;
  s.delete = async () => { s.delete = remove; throw new Error("storage away"); };
  assert.equal(await quiet(run), 3, "one could not be deleted");
  assert.equal(await run(), 1, "and is tried again");
  assert.equal(await run(), 0);
  assert.deepEqual(await Promise.all(["jobs/J/evidence/EV-OLD", "docs/DOC-OLD", "partners/V/PF-OLD"].map(there)), [false, false, false]);
  assert.deepEqual(await Promise.all(["jobs/J/evidence/EV-NEW", "jobs/J/evidence/EV-DONE", "docs/DOC-DONE"].map(there)), [true, true, true]);
  await assert.rejects(s.listParts("jobs/J/evidence/EV-PARTS", uploadId), (e) => e instanceof ProblemError && e.status === 409, "the phone starts this file again");
  assert.equal((await stores.evidence.get("EV-OLD"))!.data.clearedAt, new Date(now).toISOString());
});

/** Set to a throw-away S3 server with a bucket called "test" (CI starts MinIO). */
const s3Url = process.env.TEST_S3_ENDPOINT;
test("a real S3 server refuses a file of another size than announced", { skip: s3Url ? false : "TEST_S3_ENDPOINT is not set" }, async () => {
  const s3 = new S3Storage({ endpoint: s3Url!, bucket: "test", region: "us-east-1", accessKeyId: process.env.TEST_S3_KEY!, secretAccessKey: process.env.TEST_S3_SECRET!, forcePathStyle: true });
  const body = Buffer.alloc(1000, 7);
  const send = (url: string, b: Buffer, type?: string) => fetch(url, { method: "PUT", body: new Uint8Array(b), ...(type ? { headers: { "content-type": type } } : {}) });
  const slot = await s3.createUploadSlot("a/one", "image/jpeg", body.length);
  assert.equal((await send(slot.uploadUrl, Buffer.alloc(5000, 7), "image/jpeg")).status, 403);
  assert.equal(await s3.stat("a/one"), null);
  assert.equal((await send(slot.uploadUrl, body, "image/jpeg")).status, 200);
  assert.deepEqual(await s3.stat("a/one"), { sizeBytes: 1000, sha256: createHash("sha256").update(body).digest("hex") });
  const { uploadId } = await s3.startMultipart("a/two", "video/mp4");
  const part = await s3.createPartSlot("a/two", uploadId, 1, body.length);
  assert.equal((await send(part.uploadUrl, Buffer.alloc(999, 7))).status, 403);
  assert.equal((await send(part.uploadUrl, body, "application/octet-stream")).status, 200, "as the phone sends it");
  await s3.completeMultipart("a/two", uploadId, await s3.listParts("a/two", uploadId));
  assert.equal((await s3.stat("a/two"))!.sizeBytes, 1000);
  const again = await s3.startMultipart("a/three", "video/mp4");
  await s3.abortMultipart("a/three", again.uploadId);
  await assert.rejects(s3.listParts("a/three", again.uploadId), (e) => e instanceof ProblemError && e.code === "upload-gone");
});
