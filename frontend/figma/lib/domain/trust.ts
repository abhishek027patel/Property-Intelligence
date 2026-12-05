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
  if (value >= 1_00_00_000) return `₹${trim(value / 1_00_00_000)}Cr`;
  if (value >= 1_00_000) return `₹${trim(value / 1_00_000)}L`;
  if (value >= 1_000) return `₹${trim(value / 1_000)}k`;
  return `₹${value}`;
}

export function formatInrRange(range: InrRange): string {
  return `${formatInr(range.min)}–${formatInr(range.max)}`;
}

function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, "");
}
