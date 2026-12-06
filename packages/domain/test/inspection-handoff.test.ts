import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_FINDINGS_ID, qaItemsFromInspection, reportFindingsFromInspection } from "../src/inspection-handoff.ts";
import { emptyResult, type ChecklistItem, type InspectionDraft } from "../src/inspection.ts";

const checklist: ChecklistItem[] = [
  { id: "PLB-01", category: "Plumbing", label: "Wet areas", guidance: "" },
  { id: "STR-01", category: "Structure", label: "Walls", guidance: "" },
];
const base: InspectionDraft = { jobId: "J", checkedInAt: "2026-12-01T10:00:00Z", results: {}, rooms: [], submittedAt: null, updatedAt: "2026-12-01T11:00:00Z" };

test("each recorded issue becomes a QA item and a pre-filled report finding", () => {
  const draft: InspectionDraft = {
    ...base,
    results: {
      "PLB-01": { ...emptyResult(), coverage: "ASSESSED", severity: "MEDIUM", observation: "Damp under sink", photos: [{ id: "p", name: "p", thumbnail: "", capturedAt: "" }] },
      "STR-01": { ...emptyResult(), coverage: "ASSESSED" },
    },
  };
  const qa = qaItemsFromInspection(draft, checklist);
  assert.deepEqual(qa.map((q) => [q.findingId, q.severity, q.evidenceCount]), [["F-PLB-01", "MEDIUM", 1]]);
  const findings = reportFindingsFromInspection(draft, checklist);
  assert.equal(findings[0]?.system, "Plumbing");
  assert.equal(findings[0]?.summary, "Damp under sink");
  assert.match(findings[0]?.confidenceBasis ?? "", /1 photo/);
});

test("a clean inspection still gives QA one item to confirm", () => {
  const qa = qaItemsFromInspection({ ...base, results: { "STR-01": { ...emptyResult(), coverage: "ASSESSED" } } }, checklist);
  assert.equal(qa.length, 1);
  assert.equal(qa[0]?.findingId, NO_FINDINGS_ID);
  assert.deepEqual(reportFindingsFromInspection(base, checklist), []);
});
