import assert from "node:assert/strict";
import { test } from "node:test";
import { findEvery, MAX_PAGE, MemoryOutbox, MemoryStore } from "../src/platform/store.ts";

type Row = { id: string; customerId: string; status: string; mergedInto?: string | null; source: string; offer?: { id: string } | null };

async function seeded(n: number) {
  const store = new MemoryStore<Row>(new MemoryOutbox());
  for (let i = 0; i < n; i++) {
    const id = `R-${String(i).padStart(5, "0")}`;
    await store.save(id, { id, customerId: i % 2 ? "c-odd" : "c-even", status: i % 3 ? "OPEN" : "DONE", mergedInto: i === 4 ? "R-00000" : null, source: `Flat ${i}, Indore`, offer: i % 5 === 0 ? { id: "o-1" } : null }, 0);
  }
  return store;
}

test("find returns matching rows in id order, null meaning missing or null", async () => {
  const store = await seeded(10);
  const odd = await store.find({ customerId: "c-odd" });
  assert.deepEqual(odd.map((r) => r.id), ["R-00001", "R-00003", "R-00005", "R-00007", "R-00009"]);
  const notMerged = await store.find({ customerId: "c-even", mergedInto: null });
  assert.ok(!notMerged.some((r) => r.id === "R-00004"));
  assert.equal((await store.find({ customerId: "c-odd", status: "DONE" })).length, 2);
});

test("nested matches and counts", async () => {
  const store = await seeded(20);
  assert.equal(await store.count({ offer: { id: "o-1" } }), 4);
  assert.equal(await store.count({ offer: { id: "o-1" }, status: "DONE" }), 2);
});

test("array fields match when they hold every given value", async () => {
  const store = new MemoryStore<{ id: string; tags: string[] }>(new MemoryOutbox());
  await store.save("a", { id: "a", tags: ["x", "y"] }, 0);
  await store.save("b", { id: "b", tags: ["y"] }, 0);
  assert.deepEqual((await store.find({ tags: ["x"] })).map((r) => r.id), ["a"]);
  assert.deepEqual((await store.find({ tags: ["y"] })).map((r) => r.id), ["a", "b"]);
});

test("findText ignores case", async () => {
  const store = await seeded(3);
  assert.deepEqual((await store.findText("source", "FLAT 2, INDORE")).map((r) => r.id), ["R-00002"]);
});

test("pages are capped and continue after a cursor; findEvery reads every page", async () => {
  const store = await seeded(MAX_PAGE + 5);
  const first = await store.find({});
  assert.equal(first.length, MAX_PAGE);
  const next = await store.find({}, { after: first.at(-1)!.id });
  assert.equal(next.length, 5);
  assert.equal((await store.find({}, { limit: 3 })).length, 3);
  assert.equal((await findEvery(store, {})).length, MAX_PAGE + 5);
});
