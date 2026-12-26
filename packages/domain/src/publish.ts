/**
 * Publishing an approved report to the customer's property workspace (SSOT 5, 140.4 "deliver").
 * Pure: the backend calls it when operations delivers the report. Everything shown to the customer comes
 * from the QA-approved draft and the stored evidence — nothing is invented, and nothing is marked AI.
 */
import type { CostLine, EvidenceRecord, Finding, PassportEvent, PropertySummary, PropertyWorkspace, RecommendedAction, SystemAssessment } from "./property.ts";
import { remediationRange, type ReportDraft } from "./report.ts";
import type { ReportCorrectionNote } from "./report-corrections.ts";
import type { ConfidenceBand, Confidence } from "./trust.ts";

export type StoredEvidence = { id: string; checklistItemId: string; fileName: string; capturedAt: string; capturedBy: string; contentType?: string };

/** Inspection videos are their own kind, so every viewer shows a player instead of an image. */
const kindOf = (e: StoredEvidence): "PHOTO" | "VIDEO" => (e.contentType?.startsWith("video/") ? "VIDEO" : "PHOTO");

/** Report findings started from the inspection carry the checklist item in their id (F-<item>); its photos belong to it. */
export function findingIdForChecklistItem(checklistItemId: string): string {
  return `F-${checklistItemId}`;
}

const SEVERITY_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;
const BAND_ORDER: ConfidenceBand[] = ["LOW", "MEDIUM", "HIGH"];

/** Overall confidence: never higher than the weakest finding, and capped by how much was assessed. */
export function overallConfidence(draft: ReportDraft): Confidence {
  const assessed = draft.systems.filter((s) => s.coverage === "ASSESSED").length;
  const unassessed = draft.systems.filter((s) => s.coverage === "NOT_ASSESSED" || s.coverage === "NOT_ACCESSIBLE").length;
  const coverageBand: ConfidenceBand = unassessed > 0 ? "LOW" : assessed === draft.systems.length ? "HIGH" : "MEDIUM";
  const bands = [coverageBand, ...draft.findings.map((f) => f.confidenceBand)];
  const band = bands.reduce((lowest, b) => (BAND_ORDER.indexOf(b) < BAND_ORDER.indexOf(lowest) ? b : lowest), "HIGH" as ConfidenceBand);
  const parts = [`${assessed} of ${draft.systems.length} systems fully assessed`];
  if (draft.findings.length) parts.push(`lowest finding confidence ${draft.findings.reduce((l, f) => (BAND_ORDER.indexOf(f.confidenceBand) < BAND_ORDER.indexOf(l) ? f.confidenceBand : l), "HIGH" as ConfidenceBand).toLowerCase()}`);
  return { band, basis: `${parts.join("; ")}. Reviewed by QA.` };
}

export function publishWorkspace(input: {
  draft: ReportDraft;
  property: PropertySummary;
  evidence: StoredEvidence[];
  deliveredAt: string;
  inspectorLabel: string;
  /** For a report corrected after delivery: what changed. The report keeps its date of issue. */
  corrections?: ReportCorrectionNote[];
}): PropertyWorkspace {
  const { draft, property, evidence, deliveredAt } = input;
  const total = remediationRange(draft);
  const priced = draft.findings.filter((f) => !f.needsQuote && f.estimateMin !== null && f.estimateMax !== null);
  const needQuote = draft.findings.length - priced.length;
  const sorted = [...draft.findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const findings: Finding[] = sorted.map((f) => ({
    id: f.id,
    title: f.title,
    system: f.system,
    location: f.location,
    summary: f.summary,
    severity: f.severity,
    confidence: { band: f.confidenceBand, basis: f.confidenceBasis },
    verification: f.verification,
    issue: "ISSUE_IDENTIFIED",
    estimate: f.needsQuote || f.estimateMin === null || f.estimateMax === null ? null : { min: f.estimateMin, max: f.estimateMax },
    ...(!f.needsQuote && f.estimateMin !== null && f.estimateMax !== null && f.estimateBasis?.trim() ? { estimateBasis: f.estimateBasis.trim() } : {}),
    professionalReview: f.professionalReview,
    recommendation: f.recommendation,
    // Photos taken for the checklist item this finding came from: the evidence behind the claim.
    evidence: evidence
      .filter((e) => findingIdForChecklistItem(e.checklistItemId) === f.id)
      .map((e) => ({ id: e.id, kind: kindOf(e), caption: e.fileName, capturedAt: e.capturedAt, capturedBy: e.capturedBy, verification: "EVIDENCE_RECORDED" as const, contentPath: `/v1/evidence/${e.id}/content` })),
    conclusionChain: [
      { label: "Observation", text: f.summary },
      { label: "Finding", text: f.title },
      ...(f.professionalReview === "COMPLETED" && f.professional?.trim() ? [{ label: "Professional review" as const, text: f.professional.trim() }] : []),
      { label: "Source", text: `Inspection on ${draft.inspectedOn ?? "the inspection date"}, QA-approved report version ${draft.version}` },
    ],
  }));

  const systems: SystemAssessment[] = draft.systems.map((s) => {
    const issueCount = draft.findings.filter((f) => f.system === s.system).length;
    const coverage = s.coverage ?? "NOT_ASSESSED";
    return { system: s.system, coverage, issueCount, note: s.note, tone: issueCount > 0 ? "warn" : coverage === "ASSESSED" ? "good" : "blue" };
  });

  const actions: RecommendedAction[] = sorted
    .filter((f) => f.recommendation.trim() !== "")
    .map((f, i) => ({ order: i + 1, title: f.recommendation, timing: f.professionalReview === "REQUIRED" ? "Before commitment" : "Plan", type: "Recommendation" }));

  const costLines: CostLine[] = priced.map((f) => ({
    label: f.title,
    range: { min: f.estimateMin ?? 0, max: f.estimateMax ?? 0 },
    source: "PLATFORM_ESTIMATE",
    findingId: f.id,
    timing: f.professionalReview === "REQUIRED" ? "Before commitment" : f.severity === "LOW" ? "Within 6 months" : "Before occupancy",
  }));

  const evidenceRecords: EvidenceRecord[] = evidence.map((e) => ({
    id: e.id,
    kind: kindOf(e),
    caption: e.fileName,
    capturedAt: e.capturedAt,
    capturedBy: e.capturedBy,
    verification: "EVIDENCE_RECORDED",
    location: `Checklist item ${e.checklistItemId}`,
    relatedFindingId: draft.findings.some((f) => f.id === findingIdForChecklistItem(e.checklistItemId)) ? findingIdForChecklistItem(e.checklistItemId) : null,
    contentPath: `/v1/evidence/${e.id}/content`,
  }));

  const day = deliveredAt.slice(0, 10);
  const corrections = input.corrections ?? [];
  const passport: PassportEvent[] = [
    ...(draft.inspectedOn
      ? [{ id: `PE-${draft.jobId}-I`, date: draft.inspectedOn, title: "Pre-purchase inspection", kind: "Inspection" as const, verification: "INSPECTOR_OBSERVED" as const, provider: input.inspectorLabel, actualCost: null, documents: [], evidenceCount: evidence.length, warranty: null }]
      : []),
    { id: `PE-${draft.jobId}-R`, date: day, title: "Property Health Report delivered", kind: "Report", verification: "INSPECTOR_OBSERVED", provider: "Property Intelligence", actualCost: null, documents: [], evidenceCount: evidence.length, warranty: null, ...(corrections.length ? { corrections: corrections.map((c) => ({ acceptedAt: c.at, text: c.text })) } : {}) },
  ];

  return {
    property,
    isSample: false,
    lastUpdated: corrections.at(-1)?.at ?? deliveredAt,
    report: {
      issuedAt: day,
      reviewerLabel: "Inspected on site · reviewed by QA",
      confidence: overallConfidence(draft),
      evidenceCount: evidence.length,
      documentCount: 0,
      sourceCount: evidence.length,
      decisionSignal: draft.decisionSignal,
      decisionDetail: draft.summary,
      decisionPoints: sorted.filter((f) => f.severity === "CRITICAL" || f.severity === "HIGH" || f.professionalReview === "REQUIRED").map((f) => f.title),
      whatWeKnow: draft.summary,
      nextSteps: draft.nextSteps,
      remediation: total ?? { min: 0, max: 0 },
      remediationNote:
        `Sum of platform estimates for ${priced.length} finding${priced.length === 1 ? "" : "s"}` +
        (needQuote ? `; ${needQuote} need${needQuote === 1 ? "s" : ""} a vendor quote and ${needQuote === 1 ? "is" : "are"} not included` : "") +
        ". An estimate is not a quote.",
      aiSynthesis: null,
      systems,
      findings,
      actions,
      basis: draft.basis,
      ...(corrections.length ? { corrections } : {}),
    },
    records: {
      evidence: evidenceRecords,
      documents: [],
      missingDocuments: [],
      costs: {
        lines: costLines,
        ownership: [],
        excluded: ["Concealed conditions not visible during inspection", "Taxes and scope changes", "Items needing a vendor quote"],
        negotiation: {
          askingPrice: null,
          remediation: total ?? { min: 0, max: 0 },
          comparableCount: null,
          comparableRange: null,
          indicativeRange: null,
          confidence: { band: "LOW", basis: "No asking price or comparable sales provided" },
          discussionPoints: sorted.filter((f) => !f.needsQuote && f.estimateMin !== null).slice(0, 3).map((f) => `${f.title} (${f.id})`),
        },
        estimateDate: day,
      },
      passport,
      transformations: [],
      assistant: [],
    },
  };
}
