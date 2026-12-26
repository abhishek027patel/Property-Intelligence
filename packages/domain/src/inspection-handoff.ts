/**
 * Hand-off from the inspector's submitted inspection to QA and report authoring (SSOT 34 → 140.4).
 * Every recorded issue becomes a QA item and a report finding, so nothing the inspector recorded is lost.
 */
import type { ChecklistItem, InspectionDraft, ReturnedWork } from "./inspection.ts";
import type { OpsJob, QaFindingReview } from "./operations.ts";
import { SYSTEMS, type DraftFinding, type DraftSystem, type ReportDraft } from "./report.ts";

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

/**
 * Each system's coverage as the inspector recorded it, with the reasons. Part of a system not seen makes it limited. A
 * system the checklist does not have (documents) stays for QA to choose.
 */
export function coverageFromInspection(draft: InspectionDraft, checklist: ChecklistItem[]): DraftSystem[] {
  return SYSTEMS.map((system) => {
    const items = checklist.filter((c) => c.category === system).map((c) => ({ label: c.label, coverage: draft.results[c.id]?.coverage ?? "NOT_ASSESSED", reason: draft.results[c.id]?.coverageReason.trim() ?? "" }));
    if (items.length === 0) return { system, coverage: null, note: "" };
    const less = items.filter((i) => i.coverage !== "ASSESSED"), kinds = new Set(items.map((i) => i.coverage));
    const coverage = less.length === 0 ? "ASSESSED" : kinds.size === 1 ? items[0]!.coverage : items.some((i) => i.coverage === "ASSESSED" || i.coverage === "LIMITED") ? "LIMITED" : "NOT_ASSESSED";
    return { system, coverage, note: less.map((i) => (i.reason ? `${i.label}: ${i.reason}` : i.label)).join("; ").slice(0, 1000) };
  });
}

/** What the inspector has to correct, or null when the inspection is not back with them. */
export function returnedWork(job: Pick<OpsJob, "status" | "returned" | "qa">): ReturnedWork | null {
  if (job.status !== "IN_PROGRESS" || !job.returned) return null;
  return { ...job.returned, changes: job.qa.filter((q) => q.decision === "CHANGES_REQUESTED").map((q) => ({ title: q.title, note: q.note })) };
}

/** How a corrected inspection differs from a report draft written before it. */
export type InspectionCorrection = { submittedAt: string; added: DraftFinding[]; removed: { id: string; title: string }[] };

/**
 * After QA sends an inspection back and it is submitted again, an older report draft may no longer match it. Null when
 * the report was saved after the latest submission. `removed`: findings whose checklist item no longer has an issue.
 */
export function inspectionCorrection(report: ReportDraft, inspection: InspectionDraft, checklist: ChecklistItem[]): InspectionCorrection | null {
  if (!inspection.submittedAt || Date.parse(inspection.submittedAt) <= Date.parse(report.updatedAt)) return null;
  const now = reportFindingsFromInspection(inspection, checklist);
  const has = (list: { id: string }[], id: string) => list.some((f) => f.id === id);
  const fromChecklist = new Set(checklist.map((c) => findingId(c.id)));
  return {
    submittedAt: inspection.submittedAt,
    added: now.filter((f) => !has(report.findings, f.id)),
    removed: report.findings.filter((f) => fromChecklist.has(f.id) && !has(now, f.id)).map(({ id, title }) => ({ id, title })),
  };
}

export const CORRECTION_PROBLEM = "The inspection was corrected after this report was last saved. Check the report against it, then save it.";
