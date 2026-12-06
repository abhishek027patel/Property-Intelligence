import { test } from "node:test";
import assert from "node:assert/strict";
import { schedulingProblems, workload, type InspectorProfile } from "../src/inspectors.ts";
import { dashboardMetrics } from "../src/metrics.ts";
import type { OpsJob } from "../src/operations.ts";

const inspector: InspectorProfile = { id: "INS-01", name: "A", cities: ["Indore"], qualifications: [], active: true, userId: null, unavailable: [], dailyCapacity: 1 };

const job = (o: Partial<OpsJob>): OpsJob => ({
  id: "J", propertyId: "P", propertyTitle: "Flat", city: "Indore", customerName: "C", product: "Inspection + Report", priceInr: 14900,
  payment: "PAID", status: "REQUESTED", requestedAt: "2026-01-10T10:00:00+05:30", scheduledAt: null, inspectorId: null,
  customerNotes: "", internalNotes: "", qa: [], audit: [], ...o,
});

test("an active inspector in the job's city with free capacity can be scheduled", () => {
  assert.deepEqual(schedulingProblems(inspector, job({}), "2026-01-21T10:00:00+05:30", []), []);
});

test("city, activity, leave and capacity are checked", () => {
  assert.equal(schedulingProblems(inspector, job({ city: "Pune" }), "2026-01-21T10:00:00+05:30", []).length, 1);
  assert.equal(schedulingProblems({ ...inspector, active: false }, job({}), "2026-01-21T10:00:00+05:30", []).length, 1);
  const away = { ...inspector, unavailable: [{ from: "2026-01-20", to: "2026-01-22", reason: "Leave" }] };
  assert.match(schedulingProblems(away, job({}), "2026-01-21T10:00:00+05:30", [])[0] ?? "", /unavailable on 2026-01-21 \(Leave\)/);
  const busy = [job({ id: "OTHER", status: "SCHEDULED", inspectorId: "INS-01", scheduledAt: "2026-01-21T15:00:00+05:30" })];
  assert.match(schedulingProblems(inspector, job({}), "2026-01-21T10:00:00+05:30", busy)[0] ?? "", /capacity 1/);
});

test("dates are compared in IST", () => {
  // 20:00 UTC on the 20th is the 21st in India.
  const away = { ...inspector, unavailable: [{ from: "2026-01-21", to: "2026-01-21", reason: "" }] };
  assert.equal(schedulingProblems(away, job({}), "2026-01-20T20:00:00Z", []).length, 1);
});

test("workload counts and dashboard metrics", () => {
  const jobs = [
    job({ id: "A", status: "SCHEDULED", inspectorId: "INS-01", scheduledAt: "2026-01-21T10:00:00+05:30" }),
    job({ id: "B", status: "SUBMITTED", inspectorId: "INS-01", qa: [{ findingId: "F", title: "t", severity: "LOW", evidenceCount: 4, decision: "CHANGES_REQUESTED", note: "" }] }),
    job({ id: "C", status: "DELIVERED", audit: [{ at: "2026-01-12T10:00:00+05:30", actor: "x", action: "Report delivered to customer" }] }),
    job({ id: "D", payment: "PENDING" }),
  ];
  const w = workload("INS-01", jobs);
  assert.equal(w.upcoming, 1);
  assert.equal(w.changesRequested, 1);
  assert.equal(w.evidencePerFinding, 4);
  const m = dashboardMetrics(jobs, ["INS-01"]);
  assert.deepEqual(m.qaQueue, ["B"]);
  assert.deepEqual(m.paymentsPending, ["D"]);
  assert.deepEqual(m.turnaroundHours, { average: 48, jobs: 1 });
  assert.deepEqual(m.inspectorLoad, [{ inspectorId: "INS-01", active: 1 }]);
});
