import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, memoryStores, seedSampleData } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { RedisRateLimitStore } from "../src/http/rate-limit-store.ts";
import { SharedCache } from "../src/platform/cache.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import { connectRedis, type ShortLived } from "../src/platform/redis.ts";
import { MemoryShortLived } from "./helpers/short-lived.ts";

// What Redis does for the API (ADR-007). With TEST_REDIS_URL the same checks also run against a real one.
const REDIS = process.env.TEST_REDIS_URL;
const kinds: [string, () => ShortLived & { ready?: Promise<unknown>; close?: () => Promise<void> }][] = [["memory", () => new MemoryShortLived()], ...(REDIS ? [["Redis", () => connectRedis(REDIS)] as [string, () => ReturnType<typeof connectRedis>]] : [])];
const quietly = async (work: () => Promise<void>) => {
  const { warn } = console;
  console.warn = () => {};
  try { await work(); } finally { console.warn = warn; }
};

for (const [kind, connect] of kinds) {
  test(`request limits (${kind}): copies count together, each limit by itself, and a new window starts at zero`, async () => {
    const one = connect(), two = connect();
    await Promise.all([one.ready, two.ready]);
    try {
      const a = new RedisRateLimitStore(one), b = new RedisRateLimitStore(kind === "memory" ? one : two), user = randomUUID();
      const strict = { key: `quote:${user}`, limit: { limit: 2, windowSeconds: 60 } }, wide = { key: user, limit: { limit: 50, windowSeconds: 60 } }, now = Math.floor(Date.now() / 60_000) * 60_000 + 30_000;
      assert.deepEqual(await a.hit([strict, wide], now), [0, 0]);
      assert.deepEqual(await b.hit([strict, wide], now), [0, 0]);
      assert.deepEqual(await a.hit([strict, wide], now), [30, 0]);
      assert.deepEqual(await b.hit([strict], now + 30_000), [0]);
    } finally {
      await Promise.all([one.close?.(), two.close?.()]);
    }
  });

  test(`the cache (${kind}): read once, read again after a change, and gone after its time`, async () => {
    const redis = connect();
    await redis.ready;
    try {
      const cache = new SharedCache(redis), key = randomUUID();
      let reads = 0;
      const load = async () => ({ price: 100 + ++reads, city: "पुणे" });
      assert.deepEqual([await cache.through(key, 60, load), await cache.through(key, 60, load)].map((v) => v.price), [101, 101]);
      await cache.drop(key);
      assert.deepEqual(await cache.through(key, 0.05, load), { price: 102, city: "पुणे" });
      await new Promise((r) => setTimeout(r, 80));
      assert.equal((await cache.through(key, 60, load)).price, 103);
      await cache.drop(key);
    } finally {
      await redis.close?.();
    }
  });
}

test("Redis away: limits are counted here, answers come from the database, and nothing waits long", () => quietly(async () => {
  // Accepts connections and never answers, like a machine that hangs.
  const hangs = createServer(() => {}).listen(0);
  await new Promise((r) => hangs.once("listening", r));
  const started = Date.now(), redis = connectRedis(`redis://127.0.0.1:${(hangs.address() as AddressInfo).port}`);
  await redis.ready;
  assert.ok(Date.now() - started < 3000, "the API starts without it");
  const limits = new RedisRateLimitStore(redis), cache = new SharedCache(redis), hit = { key: "u", limit: { limit: 1, windowSeconds: 60 } }, now = Date.now();
  assert.deepEqual(await limits.hit([hit], now), [0]);
  assert.ok((await limits.hit([hit], now))[0]! > 0);
  assert.equal(await cache.through("k", 60, async () => "from the database"), "from the database");
  await cache.drop("k");
  for (let i = 0; i < 6; i++) await cache.through("k", 60, async () => i);
  const before = Date.now();
  for (let i = 0; i < 20; i++) await cache.through("k", 60, async () => i);
  assert.ok(Date.now() - before < 200, "after a few failures it is not asked for a while");
  await redis.close();
  hangs.close();
}));

test("public settings: kept between copies of the API, new at once after a change", async () => {
  process.env.NODE_ENV = "test";
  const config = { ...loadConfig(), objectStorage: { ...loadConfig().objectStorage, localDir: mkdtempSync(join(tmpdir(), "pi-redis-")), signingKey: "test-only-signing-key" } };
  const stores = memoryStores(), redis = new MemoryShortLived(), servers: Server[] = [];
  after(() => servers.forEach((s) => s.close()));
  await seedSampleData(stores);
  const copy = async () => {
    const s = createApp(config, stores, createIntegrations(config), { cache: new SharedCache(redis) }).app.listen(0);
    servers.push(s);
    await new Promise((r) => s.once("listening", r));
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  };
  const [one, two] = [await copy(), await copy()], staff = { "x-actor-role": "platform_admin", "x-actor-id": "s-1", "x-actor-name": "Admin", "content-type": "application/json", "idempotency-key": "k-settings-1" };
  const site = async (at: string) => (await fetch(`${at}/v1/site`)).json() as Promise<{ products: { priceInr: number }[] }>;
  const was = (await site(one)).products[0]!.priceInr;
  assert.equal(redis.kept.size, 1);
  const { body, etag } = await fetch(`${one}/v1/admin/settings`, { headers: staff }).then(async (r) => ({ body: await r.json() as { products: { priceInr: number }[]; aiPrices: unknown[] }, etag: r.headers.get("etag")! }));
  const products = body.products.map((p) => ({ ...p, priceInr: p.priceInr + 500 }));
  const saved = await fetch(`${one}/v1/admin/settings`, { method: "PUT", headers: { ...staff, "if-match": etag }, body: JSON.stringify({ products, aiPrices: body.aiPrices }) });
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal((await site(two)).products[0]!.priceInr, was + 500, "the other copy shows it at once");
  redis.away = true;
  await quietly(async () => assert.equal((await site(two)).products[0]!.priceInr, was + 500));
});

test("settings: Redis counts when it is there, and must be there when it is asked for", () => {
  const set = (values: Record<string, string | undefined>) => { for (const [k, v] of Object.entries(values)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  try {
    set({ REDIS_URL: "redis://localhost:6379" });
    assert.deepEqual([loadConfig().rateLimits?.store, loadConfig().redisUrl], ["redis", "redis://localhost:6379"]);
    set({ REDIS_URL: undefined });
    assert.equal(loadConfig().rateLimits?.store, "memory");
    set({ RATE_LIMIT_STORE: "redis" });
    assert.throws(() => loadConfig(), /REDIS_URL/);
  } finally {
    set({ REDIS_URL: undefined, RATE_LIMIT_STORE: undefined });
  }
});
