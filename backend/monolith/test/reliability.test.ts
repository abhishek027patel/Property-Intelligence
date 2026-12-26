import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import pg from "pg";
import { createApp, memoryStores } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { MemoryIdempotencyStore, PostgresIdempotencyStore, type IdempotencyStore } from "../src/http/idempotency.ts";
import { connectionsPerCopy, DATABASE_AREAS, isUnreachable, openDatabases, type DatabaseUrls } from "../src/platform/databases.ts";
import { createPool, migrate } from "../src/platform/db.ts";
import { EventBus, newEvent, NoopPublisher } from "../src/platform/events.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import { MAX_ATTEMPTS, OutboxRelay, retryAfterSeconds } from "../src/platform/outbox-relay.ts";
import { duplicateCandidates, duplicateSearch } from "../src/domain/property-records.ts";
import { MemoryOutbox, MemoryStore, PgOutbox, PgStore, type AggregateStore, type Outbox, type Search } from "../src/platform/store.ts";

/** Set to a throw-away PostgreSQL to run the database tests too (CI does). */
const databaseUrl = process.env.TEST_DATABASE_URL;
const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
  const { error, warn } = console;
  console.error = console.warn = () => {};
  try { return await run(); } finally { Object.assign(console, { error, warn }); }
};
const withEnv = <T>(values: Record<string, string | undefined>, run: () => T): T => {
  const old = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]));
  const set = (v: Record<string, string | undefined>) => { for (const [k, x] of Object.entries(v)) if (x === undefined) delete process.env[k]; else process.env[k] = x; };
  set(values);
  try { return run(); } finally { set(old); }
};

/* ---------------- Events (ISS-007) ---------------- */

const booked = (id: string) => newEvent("Booked", "test", id, {});

async function twoCopiesSendOnce(outbox: Outbox, count: number) {
  const sent: string[] = [];
  const copy = () => {
    const bus = new EventBus(new NoopPublisher());
    bus.subscribe("Booked", "mail", async (e) => { await new Promise((r) => setTimeout(r, 2)); sent.push(e.aggregateId); });
    return new OutboxRelay(outbox, bus);
  };
  await Promise.all([copy().drain(), copy().drain()]);
  assert.equal(sent.length, count);
  assert.equal(new Set(sent).size, count, "nothing twice");
}

test("two copies of the API send each event once", async () => {
  const outbox = new MemoryOutbox();
  for (let i = 0; i < 25; i++) outbox.add([booked(`J${i}`)]);
  await twoCopiesSendOnce(outbox, 25);
});

test("an event that fails does not hold back the next; a retry repeats only the part that failed", async () => {
  const outbox = new MemoryOutbox();
  outbox.add([booked("bad")]);
  outbox.add([booked("good")]);
  const mail: string[] = [];
  let pushWorks = false;
  const bus = new EventBus(new NoopPublisher());
  bus.subscribe("Booked", "mail", async (e) => void mail.push(e.aggregateId));
  bus.subscribe("Booked", "push", async (e) => { if (e.aggregateId === "bad" && !pushWorks) throw new Error("no answer"); });
  const relay = new OutboxRelay(outbox, bus);
  assert.equal(await quiet(() => relay.drain()), 1);
  assert.deepEqual(mail, ["bad", "good"]);
  assert.equal(await relay.drain(), 0, "it waits before the next try");
  pushWorks = true;
  outbox.events[0]!.claimedUntil = 0; // the wait is over
  assert.equal(await relay.drain(), 1);
  assert.deepEqual(mail, ["bad", "good"], "the message that went out is not sent again");
});

test("an event that keeps failing is set aside", async () => {
  const outbox = new MemoryOutbox();
  outbox.add([booked("bad")]);
  const bus = new EventBus(new NoopPublisher());
  bus.subscribe("Booked", "mail", async () => { throw new Error("no"); });
  const relay = new OutboxRelay(outbox, bus);
  for (let i = 0; i < MAX_ATTEMPTS + 3; i++) {
    await quiet(() => relay.drain());
    outbox.events[0]!.claimedUntil = 0;
  }
  assert.equal(outbox.events[0]!.attempts, MAX_ATTEMPTS);
  assert.equal(outbox.events[0]!.failed, true);
  assert.ok(retryAfterSeconds(1) >= 5 && retryAfterSeconds(50) === 3600);
});

test("one database that is down does not hold up the events of the others", async () => {
  const down = { claim: async () => { throw new Error("connection refused"); } } as unknown as Outbox;
  const up = new MemoryOutbox();
  up.add([booked("J1")]);
  assert.equal(await quiet(() => new OutboxRelay([down, up], new EventBus(new NoopPublisher())).drain()), 1);
});

/* ---------------- Repeated requests (ISS-016) and readiness (ISS-025), through the API ---------------- */

const down: { areas: (typeof DATABASE_AREAS)[number][] } = { areas: [] };
const shared = new MemoryIdempotencyStore();
const servers: Server[] = [];
const bases: string[] = [];
before(async () => {
  const config = withEnv({ NODE_ENV: "test", STORAGE: undefined, OBJECT_STORAGE_LOCAL_DIR: mkdtempSync(join(tmpdir(), "pi-reliability-")), RATE_LIMITS: "off" }, loadConfig);
  const stores = { ...memoryStores(), unavailable: async () => down.areas };
  for (let i = 0; i < 2; i++) { // two copies of the API on the same data
    const server = createApp(config, stores, createIntegrations(config), { idempotencyStore: shared }).app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    servers.push(server);
    bases.push(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  }
});
after(() => servers.forEach((s) => s.close()));

const property = { sourceMode: "address", source: "Flat 9, Retry Towers, Indore", propertyType: "Apartment", intent: "Considering purchase", city: "Indore", consent: { authorisedToShare: true, acceptedAt: "2026-12-16T00:00:00Z" } };
const post = (base: string, key: string, body: unknown = property) =>
  fetch(`${base}/v1/properties`, { method: "POST", headers: { "content-type": "application/json", "x-actor-role": "customer", "x-actor-id": "buyer", "idempotency-key": key }, body: JSON.stringify(body) });

test("the same request sent at once to two copies creates one record", async () => {
  const key = randomUUID();
  const answers = await Promise.all([post(bases[0]!, key), post(bases[1]!, key), post(bases[0]!, key)]);
  const ids = await Promise.all(answers.map(async (a) => ((await a.json()) as { id: string }).id));
  assert.deepEqual(answers.map((a) => a.status), [201, 201, 201]);
  assert.equal(new Set(ids).size, 1);
  assert.equal(answers.filter((a) => a.headers.get("idempotent-replay") === "true").length, 2);
  const mine = (await (await fetch(`${bases[0]}/v1/me/properties`, { headers: { "x-actor-role": "customer", "x-actor-id": "buyer" } })).json()) as unknown[];
  assert.equal(mine.length, 1);
});

test("readiness: another area's database being down does not take the API out; the platform's does", async () => {
  const ready = async () => { const r = await fetch(`${bases[0]}/readyz`); return [r.status, ((await r.json()) as { status: string }).status]; };
  assert.deepEqual(await ready(), [200, "ready"]);
  down.areas = ["catalog"];
  assert.deepEqual(await ready(), [200, "degraded"]);
  down.areas = ["platform"];
  assert.deepEqual(await ready(), [503, "not-ready"]);
  down.areas = [];
});

async function storeRules(store: IdempotencyStore) {
  const key = `buyer:POST:/x:${randomUUID()}`;
  const claims = await Promise.all([store.claim(key), store.claim(key), store.claim(key)]);
  assert.deepEqual([...claims].sort(), ["busy", "busy", "yours"]);
  await store.release(key);
  assert.equal(await store.claim(key), "yours", "a failed request can be done again");
  const answer = { status: 201, body: { id: "A", name: "Asha" }, headers: { etag: "1" } };
  await store.finish(key, answer);
  assert.deepEqual(await store.claim(key), answer);
  await store.release(key);
  assert.notEqual(await store.claim(`${key}2`), "busy");
}
test("idempotency store in memory", () => storeRules(new MemoryIdempotencyStore()));

test("idempotency store: without the database this copy's own memory is used", async () => {
  const pool = { query: async () => { throw new Error("connection refused"); } } as unknown as pg.Pool;
  await quiet(() => storeRules(new PostgresIdempotencyStore(pool)));
});

/* ---------------- Settings (ISS-034, ISS-024) ---------------- */

test("production refuses to start without a database, and loads no sample data by itself", () => {
  const base = { NODE_ENV: "production", STORAGE: undefined, ALLOW_MEMORY_STORAGE: undefined, ALLOW_DEV_AUTH: "true", SEED_SAMPLE_DATA: undefined };
  assert.throws(() => withEnv(base, loadConfig), /STORAGE=postgres/);
  assert.equal(withEnv({ ...base, ALLOW_MEMORY_STORAGE: "true" }, loadConfig).seedSampleData, false);
  assert.equal(withEnv({ ...base, NODE_ENV: "development" }, loadConfig).seedSampleData, true);
});

test("connections per copy: the number the production limits are based on", () => {
  const urls = (f: (a: string) => string) => Object.fromEntries(DATABASE_AREAS.map((a) => [a, f(a)])) as DatabaseUrls;
  assert.equal(connectionsPerCopy(urls((a) => a), 5), 42);
  assert.equal(connectionsPerCopy(urls(() => "one"), 20), 20);
});

test("a database that is away is told apart from a wrong one", async () => {
  const urls = Object.fromEntries(DATABASE_AREAS.map((a) => [a, "postgres://x:x@127.0.0.1:1/x"])) as DatabaseUrls;
  const databases = openDatabases(urls);
  await assert.rejects(databases.migrate(["platform"]), isUnreachable);
  assert.deepEqual(await databases.unavailable(), [...DATABASE_AREAS]);
  await databases.close();
  assert.equal(isUnreachable(Object.assign(new Error("syntax error"), { code: "42601" })), false);
});

/* ---------------- Slow outside services (ISS-015) ---------------- */

test("every outgoing call to storage, push and Keycloak has a time limit", async () => {
  const { S3Storage } = await import("../src/platform/s3-storage.ts");
  const { ExpoPushSender } = await import("../src/platform/push.ts");
  const { KeycloakStaffDirectory } = await import("../src/platform/staff-directory.ts");
  const calls: boolean[] = [];
  const spy: typeof fetch = async (_url, init) => { calls.push(init?.signal instanceof AbortSignal); throw new Error("stop"); };
  const s3 = new S3Storage({ bucket: "b", region: "r", accessKeyId: "a", secretAccessKey: "s", endpoint: "http://s3.test", fetch: spy });
  const attempts = [s3.stat("a"), s3.read("a"), s3.put("a", "text/plain", new Uint8Array(1)), s3.delete("a"), s3.startMultipart("a", "text/plain"), s3.listParts("a", "u"),
    new ExpoPushSender({ accessToken: null, fetch: spy }).send([{ to: "ExponentPushToken[x]", title: "t", body: "b", data: {} }]),
    new KeycloakStaffDirectory({ baseUrl: "http://kc.test", realm: "r", clientId: "c", clientSecret: "s" }, spy).list()];
  await Promise.allSettled(attempts);
  assert.equal(calls.length, attempts.length);
  assert.ok(calls.every(Boolean));
});

test("storage that takes the request and never answers: an error, not a request that hangs", { timeout: 20_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const silent = createServer(() => undefined).listen(0);
  await new Promise((resolve) => silent.once("listening", resolve));
  const { S3Storage } = await import("../src/platform/s3-storage.ts");
  const s3 = new S3Storage({ bucket: "b", region: "r", accessKeyId: "a", secretAccessKey: "s", forcePathStyle: true, endpoint: `http://127.0.0.1:${(silent.address() as AddressInfo).port}` });
  const reading = assert.rejects(s3.read("a"), /did not respond/);
  t.mock.timers.tick(15_000);
  await reading;
  silent.closeAllConnections();
  silent.close();
});

/* ---------------- The same on PostgreSQL ---------------- */

test("PostgreSQL: two relays, a failing event, and keys shared by two copies", { skip: databaseUrl ? false : "TEST_DATABASE_URL is not set" }, async () => {
  const urls = Object.fromEntries(DATABASE_AREAS.map((a) => [a, databaseUrl])) as DatabaseUrls;
  const databases = openDatabases(urls, { poolMax: 10 });
  const pool = databases.pool("platform");
  try {
    await databases.migrate();
    await pool.query("truncate platform.outbox, platform.idempotency_keys");
    const add = (id: string) => { const e = booked(id); return pool.query("insert into platform.outbox (event_id, event_type, aggregate_id, event) values ($1, $2, $3, $4)", [e.eventId, e.eventType, id, e]); };
    for (let i = 0; i < 60; i++) await add(`J${i}`);
    await twoCopiesSendOnce(new PgOutbox(pool), 60);
    assert.equal((await new PgOutbox(pool).pending(10)).length, 0);

    // Old records of sent messages go after 90 days; one that is not sent, or was sent lately, stays.
    await pool.query("update platform.outbox set delivered_at = now() - interval '91 days' where aggregate_id <> 'J1'");
    await add("waiting");
    await pool.query("update platform.outbox set created_at = now() - interval '200 days' where aggregate_id = 'waiting'");
    await new PgOutbox(pool).clearDelivered(90);
    assert.deepEqual((await pool.query("select aggregate_id from platform.outbox order by id")).rows.map((r: { aggregate_id: string }) => r.aggregate_id), ["J1", "waiting"]);
    await pool.query("truncate platform.outbox");

    await add("bad");
    const bus = new EventBus(new NoopPublisher());
    bus.subscribe("Booked", "mail", async () => undefined);
    bus.subscribe("Booked", "push", async () => { throw new Error("no answer"); });
    const relay = new OutboxRelay(new PgOutbox(pool), bus);
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      await quiet(() => relay.drain());
      await pool.query("update platform.outbox set claimed_until = null");
    }
    const { rows } = await pool.query("select attempts, handled, failed_at is not null as failed, last_error from platform.outbox where aggregate_id = 'bad'");
    assert.deepEqual(rows, [{ attempts: MAX_ATTEMPTS, handled: ["mail", "publisher"], failed: true, last_error: "Error: no answer" }]);

    const [a, b] = [new PostgresIdempotencyStore(pool), new PostgresIdempotencyStore(pool)];
    await storeRules(a);
    const claims = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).claim("one key")));
    assert.equal(claims.filter((c) => c === "yours").length, 1);
    await a.finish("one key", { status: 200, body: { name: "Asha" }, headers: {} });
    assert.deepEqual(await b.claim("one key"), { status: 200, body: { name: "Asha" }, headers: {} });
    const { rows: kept } = await pool.query("select key_hash, encode(answer, 'escape') as answer from platform.idempotency_keys");
    assert.ok(!JSON.stringify(kept).includes("Asha") && !JSON.stringify(kept).includes("one key"), "neither the key nor the answer can be read in the table");
    await pool.query("update platform.idempotency_keys set expires_at = now() - interval '1 second'");
    assert.equal(await b.claim("one key"), "yours", "after a day the key is free");
  } finally {
    await databases.close();
  }
});

/* ---------------- Search and lists in the database (ISS-022, ISS-023): both stores give the same answers ---------------- */

type Home = { id: string; title: string; location: string; source: string; createdBy: string; createdAt: string };
const homes: Home[] = [
  ["P1", "Lotus flat", "Indore", "Flat 12, Lotus Towers, Vijay Nagar", "c1"], ["P2", "Lotus villa", "Pune", "https://homes.test/lotus-villa_9", "c2"],
  ["P3", "Flat", "Indore", "Lotus Towers Vijay Nagar 12", "c1"], ["P4", "50% share", "Bhopal", "Plot 7", "c3"], ["P5", "Flat", "Indore", "Palm Court 4", "c4"],
].map(([id, title, location, source, createdBy], i) => ({ id: id!, title: title!, location: location!, source: source!, createdBy: createdBy!, createdAt: `2026-12-0${i + 1}T00:00:00.000Z` }));
const FIELDS = ["id", "title", "location", "source"];

async function storeAnswers(store: AggregateStore<Home>) {
  for (const h of homes) await store.save(h.id, h, 0);
  const ids = async (s: Partial<Search>) => (await store.search({ words: [], fields: FIELDS, newestBy: "createdAt", limit: 10, ...s })).map((r) => r.id);
  assert.deepEqual(await ids({}), ["P5", "P4", "P3", "P2", "P1"], "newest first");
  assert.deepEqual(await ids({ limit: 2 }), ["P5", "P4"]);
  assert.deepEqual(await ids({ words: ["LOTUS", "indore"] }), ["P3", "P1"], "every word, any field, any case");
  assert.deepEqual(await ids({ words: ["%"] }), ["P4"], "signs are only text");
  assert.deepEqual(await ids({ words: ["_"] }), ["P2"]);
  assert.deepEqual(await ids({ words: ["asha", "flat"], orIn: { field: "createdBy", values: [["c1", "c3"], []] } }), ["P3", "P1"], "a customer's name counts for its own word");
  assert.deepEqual(await ids({ words: ["lotus", "towers", "palm"], atLeast: 2 }), ["P3", "P1"]);
  for (const target of homes) { // the search never loses a possible duplicate
    const wanted = duplicateCandidates(target, homes).map((d) => d.id);
    const got = await ids({ ...duplicateSearch(target.source), fields: ["source"] });
    assert.ok(wanted.every((id) => got.includes(id)), `${target.id}: ${wanted} in ${got}`);
  }
  const [bare] = await store.find({ createdBy: "c1" }, { without: ["title", "nothing"], since: { field: "createdAt", at: "" } });
  assert.ok(bare && !Object.hasOwn(bare.data, "title") && bare.data.createdBy === "c1", "large fields can stay behind");
  assert.deepEqual((await store.findIn("createdBy", ["c1", "c3", "c1", "none"])).map((r) => r.id).sort(), ["P1", "P3", "P4"]);
  assert.deepEqual((await store.getMany(["P2", "none", "P1"])).map((r) => r.id).sort(), ["P1", "P2"]);
  assert.deepEqual([...(await store.existing(["P2", "none"]))], ["P2"]);
  assert.deepEqual([(await store.findIn("createdBy", [])).length, (await store.getMany([])).length, (await store.existing([])).size], [0, 0, 0]);
}
test("search, findIn, getMany and existing in memory", () => storeAnswers(new MemoryStore<Home>(new MemoryOutbox())));

test("the same on PostgreSQL", { skip: databaseUrl ? false : "TEST_DATABASE_URL is not set" }, async () => {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await pool.query("create schema if not exists scratch; drop table if exists scratch.homes; create table scratch.homes (id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null)");
    await storeAnswers(new PgStore<Home>(pool, "scratch.homes"));
    await pool.query("drop schema scratch cascade");
  } finally {
    await pool.end();
  }
});

test("PostgreSQL: a database change may take longer than a request, and requests keep their limit (ISS-056)", { skip: databaseUrl ? false : "TEST_DATABASE_URL is not set" }, async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-migrations-"));
  mkdirSync(join(root, "slow"));
  writeFileSync(join(root, "slow", "001_slow.sql"), "select pg_sleep(1);");
  const copies = [1, 2].map(() => createPool(databaseUrl!, { poolMax: 1, statementTimeoutMs: 300 }));
  try {
    const applied = await Promise.all(copies.map((pool) => migrate(pool, "slow", pathToFileURL(`${root}/`))));
    assert.deepEqual(applied.flat(), ["slow/001_slow.sql"], "one copy makes the change, the other waits for it");
    await assert.rejects(copies[0]!.query("select pg_sleep(1)"), /statement timeout/);
  } finally {
    await copies[0]!.query("delete from platform.schema_migrations where name like 'slow/%'");
    await Promise.all(copies.map((p) => p.end()));
  }
});
