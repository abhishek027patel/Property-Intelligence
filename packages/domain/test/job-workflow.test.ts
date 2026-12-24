import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, availableActions, qaComplete, waitingFor } from "../src/job-workflow.ts";
import type { OpsJob } from "../src/operations.ts";

const NOW = "2026-01-10T09:00:00+05:30";
const LATER = "2026-01-18T10:00:00+05:30";

function job(overrides: Partial<OpsJob> = {}): OpsJob {
  return {
    id: "J1",
    propertyId: "P1",
    propertyTitle: "Flat",
    city: "Indore",
    customerName: "Buyer",
    product: "Inspection + Report",
    priceInr: 14900,
    payment: "PENDING",
    status: "REQUESTED",
    requestedAt: NOW,
    scheduledAt: null,
    inspectorId: null,
    customerNotes: "",
    internalNotes: "",
    qa: [
      { findingId: "F1", title: "Damp", severity: "MEDIUM", evidenceCount: 3, decision: "PENDING", note: "" },
      { findingId: "F2", title: "Panel", severity: "LOW", evidenceCount: 2, decision: "PENDING", note: "" },
    ],
    audit: [],
    ...overrides,
  };
}

function must(result: ReturnType<typeof apply>): OpsJob {
  assert.ok(result.ok, result.ok ? "" : result.reason);
  return result.job;
}

test("cannot schedule before payment", () => {
  const r = apply(job(), { type: "SCHEDULE", inspectorId: "I1", scheduledAt: LATER }, "ops", NOW);
  assert.equal(r.ok, false);
});

test("scheduling needs an inspector and a future time", () => {
  const paid = must(apply(job(), { type: "MARK_PAID" }, "ops", NOW));
  assert.equal(apply(paid, { type: "SCHEDULE", inspectorId: "", scheduledAt: LATER }, "ops", NOW).ok, false);
  assert.equal(apply(paid, { type: "SCHEDULE", inspectorId: "I1", scheduledAt: "2025-01-01T00:00:00Z" }, "ops", NOW).ok, false);
  const scheduled = must(apply(paid, { type: "SCHEDULE", inspectorId: "I1", scheduledAt: LATER }, "ops", NOW));
  assert.equal(scheduled.status, "SCHEDULED");
  assert.equal(scheduled.audit.length, 2);
});

test("full happy path to delivery", () => {
  let j = must(apply(job(), { type: "MARK_PAID" }, "ops", NOW));
  j = must(apply(j, { type: "SCHEDULE", inspectorId: "I1", scheduledAt: LATER }, "ops", NOW));
  j = must(apply(j, { type: "START" }, "inspector", LATER));
  j = must(apply(j, { type: "SUBMIT" }, "inspector", LATER));
  j = must(apply(j, { type: "BEGIN_QA" }, "qa", LATER));
  assert.equal(apply(j, { type: "APPROVE" }, "qa", LATER).ok, false, "cannot approve with pending findings");
  j = must(apply(j, { type: "SET_QA", findingId: "F1", decision: "APPROVED", note: "" }, "qa", LATER));
  j = must(apply(j, { type: "SET_QA", findingId: "F2", decision: "APPROVED", note: "" }, "qa", LATER));
  assert.ok(qaComplete(j));
  j = must(apply(j, { type: "APPROVE" }, "qa", LATER));
  j = must(apply(j, { type: "DELIVER" }, "ops", LATER));
  assert.equal(j.status, "DELIVERED");
  assert.equal(j.audit.length, 9);
});

test("requesting changes needs a note and sends the job back", () => {
  let j = job({ status: "QA_REVIEW", payment: "PAID" });
  assert.equal(apply(j, { type: "SET_QA", findingId: "F1", decision: "CHANGES_REQUESTED", note: " " }, "qa", NOW).ok, false);
  assert.equal(apply(j, { type: "RETURN_TO_INSPECTOR", reason: "Retake photos" }, "qa", NOW).ok, false, "needs a changes-requested finding");
  j = must(apply(j, { type: "SET_QA", findingId: "F1", decision: "CHANGES_REQUESTED", note: "Photo is blurred" }, "qa", NOW));
  j = must(apply(j, { type: "RETURN_TO_INSPECTOR", reason: "Retake photos" }, "qa", NOW));
  assert.equal(j.status, "IN_PROGRESS");
});

test("beginning QA again resets earlier decisions", () => {
  const j = must(apply(job({ status: "SUBMITTED", qa: job().qa.map((f) => ({ ...f, decision: "APPROVED" as const })) }), { type: "BEGIN_QA" }, "qa", NOW));
  assert.ok(j.qa.every((f) => f.decision === "PENDING"));
});

test("cancelling a paid job creates a pending refund", () => {
  const paid = must(apply(job(), { type: "MARK_PAID" }, "ops", NOW));
  assert.equal(apply(paid, { type: "CANCEL", reason: "" }, "ops", NOW).ok, false);
  const cancelled = must(apply(paid, { type: "CANCEL", reason: "Buyer withdrew" }, "ops", NOW));
  assert.equal(cancelled.status, "CANCELLED");
  assert.equal(cancelled.payment, "REFUND_PENDING");
  assert.deepEqual(availableActions(cancelled), ["MARK_REFUNDED"]);
  assert.equal(must(apply(cancelled, { type: "MARK_REFUNDED" }, "ops", NOW)).payment, "REFUNDED");
});

test("cannot cancel once the inspection has started", () => {
  assert.equal(apply(job({ status: "IN_PROGRESS", payment: "PAID" }), { type: "CANCEL", reason: "x" }, "ops", NOW).ok, false);
});

test("a job says who acts next, and only a finished one has nothing left to do", () => {
  const open = ["REQUESTED", "SCHEDULED", "IN_PROGRESS", "SUBMITTED", "QA_REVIEW", "APPROVED"] as const;
  for (const status of open) assert.match(waitingFor(job({ status, payment: "PAID" })) ?? "", /^Waiting for/, status);
  assert.match(waitingFor(job({ status: "SUBMITTED", payment: "PAID" })) ?? "", /QA/);
  assert.match(waitingFor(job({ status: "CANCELLED", payment: "REFUND_PENDING" })) ?? "", /refund/);
  assert.equal(waitingFor(job({ status: "DELIVERED", payment: "PAID" })), null);
  assert.equal(waitingFor(job({ status: "CANCELLED", payment: "REFUNDED" })), null);
});
