import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSubmission, itemProblems, roomProblems } from "../src/modules/inspection/rules.ts";
import type { ChecklistItem, InspectionDraft, ItemResult } from "../src/domain/inspection.ts";

const base = (overrides: Partial<ItemResult> = {}): ItemResult => ({
  coverage: "ASSESSED",
  coverageReason: "",
  severity: null,
  observation: "",
  photos: [],
  measurement: "",
  noEvidenceReason: "",
  ...overrides,
});

const photo = { id: "p1", name: "a.jpg", thumbnail: "data:", capturedAt: "2026-01-18T10:00:00Z" };

test("an untouched item is incomplete", () => {
  assert.deepEqual(itemProblems(undefined), ["NO_COVERAGE"]);
  assert.deepEqual(itemProblems(base({ coverage: null })), ["NO_COVERAGE"]);
});

test("assessed with no issue is complete", () => {
  assert.deepEqual(itemProblems(base()), []);
});

test("not assessed, not accessible and limited need a reason", () => {
  for (const coverage of ["NOT_ASSESSED", "NOT_ACCESSIBLE", "LIMITED"] as const) {
    assert.deepEqual(itemProblems(base({ coverage })), ["COVERAGE_REASON_MISSING"]);
    assert.deepEqual(itemProblems(base({ coverage, coverageReason: "Locked room" })), []);
  }
});

test("a finding needs an observation and evidence", () => {
  assert.deepEqual(itemProblems(base({ severity: "MEDIUM" })), ["OBSERVATION_MISSING", "EVIDENCE_MISSING"]);
  assert.deepEqual(itemProblems(base({ severity: "MEDIUM", observation: "Damp patch" })), ["EVIDENCE_MISSING"]);
  assert.deepEqual(itemProblems(base({ severity: "MEDIUM", observation: "Damp patch", photos: [photo] })), []);
  assert.deepEqual(
    itemProblems(base({ severity: "LOW", observation: "Loose tile", noEvidenceReason: "Camera failed" })),
    [],
  );
});

test("whitespace does not count as text", () => {
  assert.deepEqual(itemProblems(base({ coverage: "LIMITED", coverageReason: "   " })), ["COVERAGE_REASON_MISSING"]);
});

test("room dimensions must be positive metres when given", () => {
  const room = { id: "r", room: "Kitchen", lengthM: "3.2", widthM: "", heightM: "2.9" };
  assert.deepEqual(roomProblems(room), []);
  assert.equal(roomProblems({ ...room, lengthM: "-1" }).length, 1);
  assert.equal(roomProblems({ ...room, widthM: "abc" }).length, 1);
  assert.equal(roomProblems({ ...room, room: " " }).length, 1);
});

test("submission requires check-in and every item complete", () => {
  const checklist: ChecklistItem[] = [
    { id: "a", category: "Structure", label: "Walls", guidance: "" },
    { id: "b", category: "Plumbing", label: "Leaks", guidance: "" },
  ];
  const draft: InspectionDraft = {
    jobId: "J",
    checkedInAt: null,
    results: { a: base() },
    rooms: [],
    submittedAt: null,
    updatedAt: "2026-01-18T10:00:00Z",
  };
  let check = checkSubmission(draft, checklist);
  assert.equal(check.ready, false);
  assert.equal(check.notCheckedIn, true);
  assert.equal(check.completeCount, 1);
  assert.equal(check.incomplete[0]?.item.id, "b");

  draft.checkedInAt = "2026-01-18T09:00:00Z";
  draft.results.b = base({ severity: "HIGH", observation: "Active leak", photos: [photo] });
  check = checkSubmission(draft, checklist);
  assert.equal(check.ready, true);
  assert.equal(check.findingCount, 1);
});
