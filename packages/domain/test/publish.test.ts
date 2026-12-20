import { test } from "node:test";
import assert from "node:assert/strict";
import { overallConfidence, publishWorkspace } from "../src/publish.ts";
import { emptyDraft, SYSTEMS, type DraftFinding, type ReportDraft } from "../src/report.ts";

const finding = (o: Partial<DraftFinding>): DraftFinding => ({
  id: "F-1", title: "Damp", system: "Plumbing", location: "Bedroom", summary: "Moisture seen.", severity: "MEDIUM", confidenceBand: "HIGH",
  confidenceBasis: "Meter reading", verification: "INSPECTOR_OBSERVED", needsQuote: false, estimateMin: 1000, estimateMax: 3000,
  recommendation: "Specialist review.", professionalReview: "REQUIRED", ...o,
});

test("videos are published as video evidence, photos as photos", () => {
  const ws = publishWorkspace({
    draft: draft({ findings: [finding({ id: "F-PLB-01" })] }),
    property: { id: "P", title: "T", location: "L", type: "Apartment" },
    evidence: [
      { id: "EV-1", checklistItemId: "PLB-01", fileName: "a.jpg", capturedAt: "2026-12-01T10:00:00Z", capturedBy: "INS-01", contentType: "image/jpeg" },
      { id: "EV-2", checklistItemId: "PLB-01", fileName: "leak.mov", capturedAt: "2026-12-01T10:01:00Z", capturedBy: "INS-01", contentType: "video/quicktime" },
    ],
    deliveredAt: "2026-12-03T12:00:00Z",
    inspectorLabel: "Inspector",
  });
  assert.deepEqual(ws.report.findings[0]?.evidence.map((e) => e.kind), ["PHOTO", "VIDEO"]);
  assert.deepEqual(ws.records.evidence.map((e) => e.kind), ["PHOTO", "VIDEO"]);
});

test("photos are attached to the finding that came from their checklist item", () => {
  const ws = publishWorkspace({
    draft: draft({ findings: [finding({ id: "F-PLB-01" })] }),
    property: { id: "P", title: "T", location: "L", type: "Apartment" },
    evidence: [
      { id: "EV-1", checklistItemId: "PLB-01", fileName: "a.jpg", capturedAt: "2026-12-01T10:00:00Z", capturedBy: "INS-01" },
      { id: "EV-2", checklistItemId: "STR-09", fileName: "b.jpg", capturedAt: "2026-12-01T10:00:00Z", capturedBy: "INS-01" },
    ],
    deliveredAt: "2026-12-03T12:00:00Z",
    inspectorLabel: "Inspector",
  });
  assert.deepEqual(ws.report.findings[0]?.evidence.map((e) => e.id), ["EV-1"]);
  assert.equal(ws.report.findings[0]?.evidence[0]?.contentPath, "/v1/evidence/EV-1/content");
  assert.deepEqual(ws.records.evidence.map((e) => e.relatedFindingId), ["F-PLB-01", null]);
});

function draft(o: Partial<ReportDraft> = {}): ReportDraft {
  return {
    ...emptyDraft("JOB-1", "PI-IND-2026-000001", "2 BHK", "Indore", "qa"),
    inspectedOn: "2026-12-01", decisionSignal: "Proceed with one condition.", summary: "One issue.", nextSteps: "Get the damp checked.",
    systems: SYSTEMS.map((system) => ({ system, coverage: "ASSESSED", note: "" })),
    findings: [finding({}), finding({ id: "F-2", title: "Cracked tile", severity: "LOW", needsQuote: true, estimateMin: null, estimateMax: null, professionalReview: "NOT_REQUIRED", confidenceBand: "MEDIUM" })],
    ...o,
  };
}

test("confidence is capped by the weakest finding and by coverage", () => {
  assert.equal(overallConfidence(draft()).band, "MEDIUM");
  assert.equal(overallConfidence(draft({ findings: [] })).band, "HIGH");
  const limited = draft({ findings: [], systems: SYSTEMS.map((system) => ({ system, coverage: system === "Documents" ? "NOT_ASSESSED" : "ASSESSED", note: "x" })) });
  assert.equal(overallConfidence(limited).band, "LOW");
});

test("published workspace comes only from the approved draft and stored evidence", () => {
  const ws = publishWorkspace({
    draft: draft(),
    property: { id: "PI-IND-2026-000001", title: "2 BHK Apartment", location: "Indore", type: "Apartment" },
    evidence: [
      { id: "EV-1", checklistItemId: "PLB-01", fileName: "wall.jpg", capturedAt: "2026-12-01T10:00:00Z", capturedBy: "INS-01" },
      { id: "EV-2", checklistItemId: "STR-09", fileName: "roof.jpg", capturedAt: "2026-12-01T10:05:00Z", capturedBy: "INS-01" },
    ],
    deliveredAt: "2026-12-03T12:00:00Z",
    inspectorLabel: "Inspector",
  });
  assert.equal(ws.isSample, false);
  assert.equal(ws.report.aiSynthesis, null, "a reviewer-written report is not labelled AI");
  assert.deepEqual(ws.report.remediation, { min: 1000, max: 3000 });
  assert.match(ws.report.remediationNote, /1 needs a vendor quote/);
  assert.equal(ws.report.findings[0]?.estimate?.max, 3000);
  assert.equal(ws.report.findings[1]?.estimate, null, "needs a quote → no number shown");
  assert.equal(ws.report.systems.find((s) => s.system === "Plumbing")?.issueCount, 2);
  assert.equal(ws.report.evidenceCount, 2);
  assert.equal(ws.records.costs.negotiation.askingPrice, null);
  assert.deepEqual(ws.report.decisionPoints, ["Damp"]);
  assert.equal(ws.records.passport.length, 2);
});
