/**
 * Report authoring (SSOT 5, A.16, 130.8, 140.4): the draft a QA reviewer turns into the customer's
 * Property Health Report. Rules are pure and tested; the backend must apply the same checks.
 */
import { coverageLabel, type AssessmentCoverage, type ConfidenceBand, type Severity, type VerificationLevel } from "./trust.ts";
import type { ReviewStatus, SystemName } from "./property.ts";

export type DraftSystem = {
  system: SystemName;
  coverage: AssessmentCoverage | null;
  /** Required when not fully assessed. */
  note: string;
};

export type DraftFinding = {
  id: string;
  title: string;
  system: SystemName;
  location: string;
  summary: string;
  severity: Severity;
  confidenceBand: ConfidenceBand;
  confidenceBasis: string;
  verification: VerificationLevel;
  needsQuote: boolean;
  estimateMin: number | null;
  estimateMax: number | null;
  /** How the estimate was made (cost library item, quantity, assumptions, exclusions, date). */
  estimateBasis?: string;
  recommendation: string;
  professionalReview: ReviewStatus;
  /** Who reviewed it: name, qualification and registration number. Needed when the review is completed. */
  professional?: string;
};

export type ReportDraft = {
  jobId: string;
  propertyId: string;
  propertyTitle: string;
  location: string;
  inspectedOn: string | null; // ISO date
  decisionSignal: string;
  summary: string;
  nextSteps: string;
  basis: string;
  systems: DraftSystem[];
  findings: DraftFinding[];
  version: number;
  updatedAt: string;
  updatedBy: string;
};

export const SYSTEMS: SystemName[] = ["Structure", "Electrical", "Plumbing", "Interior", "Exterior", "Documents"];

export const DEFAULT_BASIS =
  "This report reflects evidence available on the inspection date. Observations are visual unless stated. Cost ranges are indicative platform estimates and exclude concealed conditions, taxes and scope changes. Document review is not a title guarantee. Obtain qualified professional and legal advice before commitment.";

/** Wording that implies certification or a guarantee (SSOT 5, 21, 129.5). */
const FORBIDDEN = /\b(passed|certif(?:y|ies|ied)|guarantee(?:s|d)?|100% safe|structurally safe|title (?:is )?clear|no risk)\b/i;

export function forbiddenWording(text: string): string | null {
  const match = FORBIDDEN.exec(text);
  return match ? match[0] : null;
}

function blank(value: string): boolean {
  return value.trim() === "";
}

/** Everything that stops the report from being approved. Empty list = ready. */
export function reportProblems(draft: ReportDraft): string[] {
  const problems: string[] = [];
  if (blank(draft.decisionSignal)) problems.push("Add the decision signal (one line).");
  if (blank(draft.summary)) problems.push("Add the executive summary.");
  if (blank(draft.nextSteps)) problems.push("Add what the buyer should do next.");
  if (blank(draft.basis)) problems.push("Add the report basis and limitations.");
  if (!draft.inspectedOn) problems.push("Add the inspection date.");

  for (const name of SYSTEMS) {
    const system = draft.systems.find((s) => s.system === name);
    if (!system || system.coverage === null) problems.push(`${name}: choose the assessment coverage.`);
    else if (system.coverage !== "ASSESSED" && blank(system.note)) problems.push(`${name}: say why it was not fully assessed.`);
  }

  for (const f of draft.findings) {
    const label = `${f.id} ${f.title || "(untitled)"}`;
    if (blank(f.title)) problems.push(`${label}: add a title.`);
    if (blank(f.summary)) problems.push(`${label}: describe what was observed.`);
    if (blank(f.location)) problems.push(`${label}: add the location.`);
    if (blank(f.confidenceBasis)) problems.push(`${label}: explain the confidence.`);
    if (blank(f.recommendation)) problems.push(`${label}: add a recommendation.`);
    if (!f.needsQuote) {
      if (f.estimateMin === null || f.estimateMax === null) problems.push(`${label}: add an estimate range or mark it as needing a quote.`);
      else if (f.estimateMin < 0 || f.estimateMin > f.estimateMax) problems.push(`${label}: the estimate range is invalid.`);
    }
    if (f.verification === "AI_DETECTED" && f.professionalReview !== "REQUIRED") {
      problems.push(`${label}: AI-detected — confirm it on site or mark professional review as required.`);
    }
    if (f.verification === "PROFESSIONALLY_VERIFIED" && f.professionalReview !== "COMPLETED") problems.push(`${label}: professionally verified needs a completed professional review.`);
    if (f.professionalReview === "COMPLETED" && blank(f.professional ?? "")) problems.push(`${label}: name the professional who reviewed it, with the registration number.`);
  }

  const texts: [string, string][] = [
    ["Decision signal", draft.decisionSignal],
    ["Summary", draft.summary],
    ["Next steps", draft.nextSteps],
    // Ours says that a document review is not a title guarantee; that is what it should say.
    ["Basis", draft.basis.replace(DEFAULT_BASIS, "")],
    ...draft.systems.map((s): [string, string] => [`${s.system} reason`, s.note]),
    ...draft.findings.flatMap((f): [string, string][] => [
      [`${f.id} title`, f.title],
      [`${f.id} location`, f.location],
      [`${f.id} summary`, f.summary],
      [`${f.id} confidence basis`, f.confidenceBasis],
      [`${f.id} estimate basis`, f.estimateBasis ?? ""],
      [`${f.id} recommendation`, f.recommendation],
    ]),
  ];
  for (const [where, text] of texts) {
    const word = forbiddenWording(text);
    if (word) problems.push(`${where}: avoid "${word}" — it implies certification or a guarantee.`);
  }
  return problems;
}

/** How much was seen, from least to most. The two at the bottom differ in why, not in how much. */
const SEEN: Record<AssessmentCoverage, number> = { NOT_ASSESSED: 0, NOT_ACCESSIBLE: 0, LIMITED: 1, ASSESSED: 2 };

/**
 * Not assessed is never passed: a report cannot say that more of a system was assessed than the inspector recorded
 * (coverageFromInspection). Less is fine. Null when there is no inspection to compare with.
 */
export function coverageProblems(draft: ReportDraft, inspected: DraftSystem[] | null): string[] {
  return (inspected ?? []).flatMap((i) => {
    const said = draft.systems.find((s) => s.system === i.system)?.coverage;
    if (!i.coverage || !said || SEEN[said] <= SEEN[i.coverage]) return [];
    return [`${i.system}: the inspector recorded "${coverageLabel[i.coverage]}" (${i.note}). The report cannot say more was assessed.`];
  });
}

export function remediationRange(draft: ReportDraft): { min: number; max: number } | null {
  const priced = draft.findings.filter((f) => !f.needsQuote && f.estimateMin !== null && f.estimateMax !== null);
  if (priced.length === 0) return null;
  return {
    min: priced.reduce((n, f) => n + (f.estimateMin ?? 0), 0),
    max: priced.reduce((n, f) => n + (f.estimateMax ?? 0), 0),
  };
}

export function emptyDraft(jobId: string, propertyId: string, propertyTitle: string, location: string, by: string): ReportDraft {
  return {
    jobId,
    propertyId,
    propertyTitle,
    location,
    inspectedOn: null,
    decisionSignal: "",
    summary: "",
    nextSteps: "",
    basis: DEFAULT_BASIS,
    systems: SYSTEMS.map((system) => ({ system, coverage: null, note: "" })),
    findings: [],
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy: by,
  };
}
