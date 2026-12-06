import { test } from "node:test";
import assert from "node:assert/strict";
import { aiUsage, analytics } from "../src/analytics.ts";
import { defaultSettings, settingsProblems } from "../src/settings.ts";
import { permissionsFor } from "../src/access.ts";
import type { OpsJob } from "../src/operations.ts";

const job = (o: Partial<OpsJob>): OpsJob => ({
  id: "J", propertyId: "P", propertyTitle: "T", city: "Indore", customerName: "C", product: "Inspection + Report", priceInr: 14900, payment: "PENDING", status: "REQUESTED",
  requestedAt: "2026-12-01T10:00:00Z", scheduledAt: null, inspectorId: null, customerNotes: "", internalNotes: "", qa: [], audit: [], ...o,
});

test("funnel, money, turnaround and city split", () => {
  const a = analytics({
    propertiesCreatedAt: ["2026-11-30T10:00:00Z", "2026-12-01T09:00:00Z", "2026-10-01T00:00:00Z"],
    jobs: [
      job({ id: "A", payment: "PAID", status: "DELIVERED", audit: [{ at: "2026-12-03T10:00:00Z", actor: "x", action: "Report delivered to customer" }], qa: [{ findingId: "F", title: "t", severity: "LOW", evidenceCount: 1, decision: "CHANGES_REQUESTED", note: "" }] }),
      job({ id: "B", city: "Pune", payment: "REFUNDED", status: "CANCELLED" }),
      job({ id: "C" }),
    ],
    payments: [
      { jobId: "A", kind: "PAYMENT", amountInr: 14900, recordedAt: "2026-12-01T11:00:00Z" },
      { jobId: "B", kind: "PAYMENT", amountInr: 14900, recordedAt: "2026-12-01T11:00:00Z" },
      { jobId: "B", kind: "REFUND", amountInr: 14900, recordedAt: "2026-12-02T11:00:00Z" },
    ],
    cases: [],
    from: "2026-11-01T00:00:00Z",
    to: null,
  });
  assert.deepEqual(a.funnel, { propertiesAdded: 2, inspectionsRequested: 3, paid: 2, inspected: 1, delivered: 1, cancelled: 1 });
  assert.deepEqual(a.money, { receivedInr: 29800, refundedInr: 14900, netInr: 14900, refunds: 1 });
  assert.deepEqual(a.turnaroundHours, { median: 48, jobs: 1 });
  assert.equal(a.quality.changesRequested, 1);
  assert.deepEqual(a.byCity[0], { city: "Indore", requested: 2, delivered: 1 });
});

test("AI usage groups by feature and model and estimates cost only where a price is set", () => {
  const calls = [
    { feature: "assistant", provider: "anthropic", model: "m1", inputTokens: 1_000_000, outputTokens: 100_000, latencyMs: 900, status: "ok", at: "2026-12-01T00:00:00Z" },
    { feature: "assistant", provider: "anthropic", model: "m1", inputTokens: 0, outputTokens: 0, latencyMs: null, status: "error", at: "2026-12-01T00:00:00Z" },
    { feature: "assistant", provider: "openai", model: "m2", inputTokens: 500, outputTokens: 50, latencyMs: 400, status: "ok", at: "2026-12-01T00:00:00Z" },
  ];
  const u = aiUsage(calls, [{ provider: "anthropic", model: "m1", inputPerMillionInr: 250, outputPerMillionInr: 1250 }], null, null);
  const m1 = u.rows.find((r) => r.model === "m1");
  assert.equal(m1?.calls, 2);
  assert.equal(m1?.failed, 1);
  assert.equal(m1?.estimatedCostInr, 375);
  assert.equal(u.rows.find((r) => r.model === "m2")?.estimatedCostInr, null);
  assert.equal(u.unpricedCalls, 1);
});

test("settings validation and W3 permissions", () => {
  const s = defaultSettings();
  assert.deepEqual(settingsProblems(s), []);
  assert.equal(settingsProblems({ ...s, products: s.products.map((p) => ({ ...p, priceInr: 10 })) }).length, 2);
  assert.equal(settingsProblems({ ...s, products: s.products.map((p) => ({ ...p, available: false })) })[0], "At least one product must be available.");
  assert.ok(permissionsFor(["platform_admin"]).includes("settings.manage"));
  assert.ok(!permissionsFor(["operations"]).includes("settings.manage"));
  assert.ok(permissionsFor(["security_admin"]).includes("integrations.view"));
});
