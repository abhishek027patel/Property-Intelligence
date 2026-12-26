/**
 * Trust model — SSOT Section 10 (v2.1).
 * Three independent dimensions. Never collapse them into one status or one score.
 */

/** Was the area or item looked at? */
export type AssessmentCoverage = "NOT_ASSESSED" | "NOT_ACCESSIBLE" | "LIMITED" | "ASSESSED";

/** Who or what stands behind the claim? */
export type VerificationLevel = "AI_DETECTED" | "EVIDENCE_RECORDED" | "INSPECTOR_OBSERVED" | "PROFESSIONALLY_VERIFIED";

/** What is the state of the problem? */
export type IssueLifecycle =
  | "NO_ISSUE_OBSERVED"
  | "ISSUE_IDENTIFIED"
  | "REMEDIATION_RECOMMENDED"
  | "REMEDIATION_IN_PROGRESS"
  | "REMEDIATION_COMPLETED"
  | "COMPLETION_VERIFIED"
  | "WARRANTY_VERIFIED";

export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

/** Confidence is a labelled band with a stated basis — not a numeric probability — until calibrated data exists. */
export type ConfidenceBand = "LOW" | "MEDIUM" | "HIGH";

export type Confidence = {
  band: ConfidenceBand;
  basis: string;
};

export const coverageLabel: Record<AssessmentCoverage, string> = {
  NOT_ASSESSED: "Not assessed",
  NOT_ACCESSIBLE: "Not accessible",
  LIMITED: "Limited inspection",
  ASSESSED: "Assessed",
};

export const verificationLabel: Record<VerificationLevel, string> = {
  AI_DETECTED: "AI-detected · awaiting review",
  EVIDENCE_RECORDED: "Evidence recorded",
  INSPECTOR_OBSERVED: "Inspector observed",
  PROFESSIONALLY_VERIFIED: "Professionally verified",
};

/** Short form for badges. */
export const verificationShort: Record<VerificationLevel, string> = {
  AI_DETECTED: "AI · needs review",
  EVIDENCE_RECORDED: "Recorded",
  INSPECTOR_OBSERVED: "Inspector observed",
  PROFESSIONALLY_VERIFIED: "Prof. verified",
};

export const issueLabel: Record<IssueLifecycle, string> = {
  NO_ISSUE_OBSERVED: "No issue observed in assessed area",
  ISSUE_IDENTIFIED: "Issue identified",
  REMEDIATION_RECOMMENDED: "Remediation recommended",
  REMEDIATION_IN_PROGRESS: "Remediation in progress",
  REMEDIATION_COMPLETED: "Remediation completed",
  COMPLETION_VERIFIED: "Completion verified",
  WARRANTY_VERIFIED: "Warranty verified",
};

export const confidenceLabel: Record<ConfidenceBand, string> = {
  LOW: "Low confidence",
  MEDIUM: "Medium confidence",
  HIGH: "High confidence",
};

/** Money is always a range in INR, never a single precise figure, for estimates. */
export type InrRange = { min: number; max: number };

export function formatInr(value: number): string {
  if (value >= 1_00_00_000) return `₹${trim(value / 1_00_00_000, 2)}Cr`;
  if (value >= 1_00_000) return `₹${trim(value / 1_00_000, 1)}L`;
  if (value >= 1_000) return `₹${trim(value / 1_000, 0)}k`;
  return `₹${value}`;
}

/** Estimated repairs in total. Findings that all need a quote have no total: that is not ₹0. */
export const repairsText = (r: { min: number; max: number }): string => (r.max > 0 ? formatInrRange(r) : "None priced");

export function formatInrRange(range: InrRange): string {
  if (range.min === range.max) return formatInr(range.min);
  return `${formatInr(range.min)}–${formatInr(range.max)}`;
}

/** In full rupees, for small amounts where "₹1k" would hide the difference. */
export const formatInrRangeFull = (r: InrRange): string => [...new Set([r.min, r.max])].map((n) => `₹${n.toLocaleString("en-IN")}`).join("–");

export function sumRanges(ranges: InrRange[]): InrRange {
  return ranges.reduce((acc, r) => ({ min: acc.min + r.min, max: acc.max + r.max }), { min: 0, max: 0 });
}

function trim(n: number, digits: number): string {
  // Zeros go only after a decimal point: 99.6 thousand is "100k", not "1k".
  return Number.isInteger(n) ? String(n) : n.toFixed(digits).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}
