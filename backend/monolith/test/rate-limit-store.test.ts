import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pool } from "pg";
import { MemoryRateLimitStore, PostgresRateLimitStore } from "../src/http/rate-limit-store.ts";

const limit = { limit: 2, windowSeconds: 60 };

test("memory store: waits per limit, in order", async () => {
  const store = new MemoryRateLimitStore();
  const now = 1_000_000;
  for (let i = 0; i < 2; i++) assert.deepEqual(await store.hit([{ key: "a", limit }], now), [0]);
  const [wait] = await store.hit([{ key: "a", limit }], now);
  assert.ok(wait! > 0);
});

test("postgres store: one query for all limits; a count above the limit means wait until the window ends", async () => {
  const queries: unknown[][] = [];
  const pool = {
    query: async (sql: string, params: unknown[]) => {
      queries.push(params);
      if (sql.startsWith("delete")) return { rows: [] };
      return { rows: [{ i: 0, count: 1 }, { i: 1, count: 3 }] };
    },
  } as unknown as Pool;
  const store = new PostgresRateLimitStore(pool);
  const now = 90_000; // 30 s into a 60 s window
  const waits = await store.hit([{ key: "ip:1", limit }, { key: "coupon:ip:1", limit }], now);
  assert.deepEqual(waits, [0, 30]);
  assert.deepEqual(queries[0], [["ip:1", "coupon:ip:1"], [60_000, 60_000]]);
});

test("postgres store: if the database fails, this copy's own counters still apply", async () => {
  const pool = { query: async () => { throw new Error("connection refused"); } } as unknown as Pool;
  const store = new PostgresRateLimitStore(pool);
  const warn = console.warn;
  console.warn = () => {};
  try {
    const now = 1_000_000;
    await store.hit([{ key: "u", limit }], now);
    await store.hit([{ key: "u", limit }], now);
    const [wait] = await store.hit([{ key: "u", limit }], now);
    assert.ok(wait! > 0, "limits still enforced per copy");
  } finally {
    console.warn = warn;
  }
});
