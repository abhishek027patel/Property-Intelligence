import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { AREA_OF } from "../src/databases.ts";
import { differsAt, KINDS, LOGS, sameContent, type Facts, type Json } from "../src/tables.ts";

const facts: Facts = { customerNames: new Map([["asha", "Asha"]]), pinned: new Map([["JOB-1", { address: "Flat 4", checklistId: "RES-V0" }]]) };
const kind = (from: string) => KINDS.find((k) => k.from === from)!;
const job: Json = {
  id: "JOB-1", propertyId: "PI-1", propertyTitle: "Flat", city: "Indore", customerName: "Asha", customerId: "asha", customerEmail: null, customerPhone: null, whatsappOptIn: false, accessContact: "", product: "Inspection + Report",
  priceInr: 100, listPriceInr: 120, discountInr: 20, offer: { id: "O-1", label: "New", code: null }, payment: "PAID", paymentReview: { reason: "PAID_TWICE" }, paymentLink: { id: "plink", url: "https://pay.test", expiresAt: "2026-12-30T00:00:00Z" },
  status: "SCHEDULED", requestedAt: "2026-12-01T10:00:00.000Z", scheduledAt: "2027-04-05T10:00:00+05:30", inspectorId: "INS-1", customerNotes: "", internalNotes: "", qa: [], audit: [], returned: null,
};

test("every table of the monolith has a place in the services, or is known to stay", () => {
  const root = new URL("../../../monolith/migrations/", import.meta.url), tables = new Set<string>();
  for (const area of readdirSync(root)) for (const file of readdirSync(new URL(`${area}/`, root))) for (const [, name] of readFileSync(new URL(`${area}/${file}`, root), "utf8").matchAll(/create (?:unlogged )?table if not exists ([a-z_.]+)/g)) tables.add(name!);
  // Written with the job; sent before the move; only for requests that are under way (inspection-service takes a lock).
  const stay = ["operations.booking_slots", "inspection.jobs", "platform.outbox", "platform.idempotency_keys", "platform.rate_limits"];
  assert.deepEqual([...tables].filter((t) => !stay.includes(t)).sort(), [...KINDS.map((k) => k.from), ...LOGS.map((l) => l.from)].sort());
  for (const t of tables) assert.ok(AREA_OF[t.split(".")[0]!], t);
});

test("a booking goes there and back whole, and its copies say the same", () => {
  const rows = kind("operations.jobs").out({ id: "JOB-1", version: 3, data: job, updated_at: "2026-12-02T00:00:00Z" }, facts);
  assert.ok(sameContent(kind("operations.jobs").back(rows[0]!.row), job));
  assert.deepEqual([rows[0]!.row.address, rows[0]!.row.version], ["Flat 4", 2]);
  assert.deepEqual(rows.slice(1).map((r) => [r.db, r.table, r.row.status]), [["property", "job_view", "SCHEDULED"], ["documents", "documents_jobview", "SCHEDULED"], ["evidence", "job_view", "SCHEDULED"]]);
});

test("a moment that a Java service wrote as a number comes back as text", () => {
  const { row } = kind("operations.jobs").out({ id: "JOB-1", version: 1, data: job, updated_at: "" }, facts)[0]!;
  const back = kind("operations.jobs").back({ ...row, audit: [{ at: 1798303139.0336497, actor: "Ops", action: "Payment recorded" }], returned: { at: 1798303139, reason: "Blurred" } });
  assert.deepEqual([back.audit, back.returned], [[{ at: "2026-12-26T16:38:59.033Z", actor: "Ops", action: "Payment recorded" }], { at: "2026-12-26T16:38:59.000Z", reason: "Blurred" }]);
});

test("a field without a place is found, and named without its content", () => {
  const more = { ...job, secretWish: "a lift" }, k = kind("operations.jobs");
  const again = k.back(k.out({ id: "JOB-1", version: 1, data: more, updated_at: "" }, facts)[0]!.row);
  assert.equal(sameContent(again, more), false);
  assert.equal(differsAt(more, again), "secretWish");
});

test("what counts as the same", () => {
  assert.ok(sameContent({ a: null, at: "2027-04-05T10:00:00+05:30" }, { at: "2027-04-05T04:30:00.000Z" }));
  assert.ok(!sameContent({ a: [1, 2] }, { a: [2, 1] }));
  assert.ok(!sameContent({ day: "2027-04-05" }, { day: "2027-04-06" }));
  assert.equal(differsAt({ a: { b: 1, c: 2 } }, { a: { b: 1, c: 3 } }), "a.c");
});
