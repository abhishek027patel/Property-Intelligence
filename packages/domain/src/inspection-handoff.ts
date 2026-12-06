/**
 * Hand-off from the inspector's submitted inspection to QA and report authoring (SSOT 34 → 140.4).
 * Every recorded issue becomes a QA item and a report finding, so nothing the inspector recorded is lost.
 */
import type { ChecklistItem, InspectionDraft } from "./inspection.ts";
import type { QaFindingReview } from "./operations.ts";
import type { DraftFinding } from "./report.ts";

export const NO_FINDINGS_ID = "COVERAGE";

import { findingIdForChecklistItem as findingId } from "./publish.ts";

function issues(draft: InspectionDraft, checklist: ChecklistItem[]) {
  return checklist.flatMap((item) => {
    const r = draft.results[item.id];
    return r && r.severity ? [{ item, r }] : [];
  });
}

/** QA items: one per recorded issue; if none, one item asking QA to confirm coverage (an empty QA list cannot be approved). */
export function qaItemsFromInspection(draft: InspectionDraft, checklist: ChecklistItem[]): QaFindingReview[] {
  const found = issues(draft, checklist);
  if (found.length === 0) {
    const photos = Object.values(draft.results).reduce((n, r) => n + r.photos.length, 0);
    return [{ findingId: NO_FINDINGS_ID, title: "No issues recorded — confirm coverage and evidence", severity: "NONE", evidenceCount: photos, decision: "PENDING", note: "" }];
  }
  return found.map(({ item, r }) => ({
    findingId: findingId(item.id),
    title: `${item.label}${r.observation ? ` — ${r.observation.slice(0, 80)}` : ""}`,
    severity: r.severity ?? "MEDIUM",
    evidenceCount: r.photos.length,
    decision: "PENDING",
    note: "",
  }));
}

/** Report findings pre-filled from the inspection: QA then writes the customer wording, estimate and recommendation. */
export function reportFindingsFromInspection(draft: InspectionDraft, checklist: ChecklistItem[]): DraftFinding[] {
  return issues(draft, checklist).map(({ item, r }) => ({
    id: findingId(item.id),
    title: item.label,
    system: item.category,
    location: "",
    summary: r.observation,
    severity: r.severity ?? "MEDIUM",
    confidenceBand: "MEDIUM",
    confidenceBasis: r.photos.length ? `Inspector observation with ${r.photos.length} photo(s)` : r.noEvidenceReason ? `Inspector observation; no photo: ${r.noEvidenceReason}` : "",
    verification: "INSPECTOR_OBSERVED",
    needsQuote: false,
    estimateMin: null,
    estimateMax: null,
    recommendation: "",
    professionalReview: "NOT_REQUIRED",
  }));
}
