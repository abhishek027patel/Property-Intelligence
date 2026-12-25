/**
 * Mistakes in an approved report (audit ISS-021; decided by the owner on 25 Dec 2026).
 *
 * A customer or a member of staff says what is wrong and what they suggest. QA accepts or rejects it. After accepting,
 * QA edits a copy; the approved report stays as it is until QA publishes the corrected version, with a note for the
 * customer. Every request and decision stays visible to staff, the platform admin included.
 */
import type { JobStatus } from "./operations.ts";
import type { ReportDraft } from "./report.ts";

export type ReportCorrectionStatus = "OPEN" | "ACCEPTED" | "REJECTED" | "PUBLISHED";
export const reportCorrectionLabel: Record<ReportCorrectionStatus, string> = {
  OPEN: "Waiting for QA",
  ACCEPTED: "Accepted, being corrected",
  REJECTED: "Rejected",
  PUBLISHED: "Corrected",
};

export type ReportCorrection = {
  id: string;
  jobId: string;
  propertyTitle: string;
  at: string;
  from: "CUSTOMER" | "STAFF";
  byId: string;
  byName: string;
  /** A finding's id, or one of CORRECTION_PARTS. */
  about: string;
  aboutLabel: string;
  wrong: string;
  suggestion: string;
  status: ReportCorrectionStatus;
  decidedAt: string | null;
  decidedBy: string | null;
  /** Why, in QA's words. Whoever reported it sees this. */
  note: string | null;
  publishedAt: string | null;
};

/** What a customer sees of a request of their own: never who at the company decided. */
export type OwnReportCorrection = Pick<ReportCorrection, "id" | "at" | "aboutLabel" | "wrong" | "suggestion" | "status" | "note" | "publishedAt">;
export const ownCorrectionView = ({ id, at, aboutLabel, wrong, suggestion, status, note, publishedAt }: ReportCorrection): OwnReportCorrection => ({ id, at, aboutLabel, wrong, suggestion, status, note, publishedAt });

export type ReportCorrectionInput = { about: string; wrong: string; suggestion: string };

export const CORRECTION_PARTS = [
  ["SUMMARY", "Summary and decision"],
  ["COVERAGE", "What was assessed"],
  ["COSTS", "Costs"],
  ["OTHER", "Something else"],
] as const;

export function correctionChoices(findings: { id: string; title: string }[]): { value: string; label: string }[] {
  return [...findings.map((f) => ({ value: f.id, label: `Finding: ${f.title}` })), ...CORRECTION_PARTS.map(([value, label]) => ({ value, label }))];
}

const MIN = 10;
export const MAX_CORRECTION_TEXT = 1000;
export const MAX_WAITING = 10;
/** Before approval the report is simply edited. */
export const CORRECTABLE: readonly JobStatus[] = ["APPROVED", "DELIVERED"];

export function reportCorrectionProblems(input: ReportCorrectionInput, findings: { id: string; title: string }[], waiting: number): string[] {
  const problems: string[] = [];
  if (!correctionChoices(findings).some((c) => c.value === input.about)) problems.push("Choose which part of the report it is about.");
  if (input.wrong.trim().length < MIN) problems.push(`Say what is wrong (at least ${MIN} characters).`);
  if (input.suggestion.trim().length < MIN) problems.push(`Say what you suggest (at least ${MIN} characters).`);
  if (Math.max(input.wrong.length, input.suggestion.length) > MAX_CORRECTION_TEXT) problems.push(`Keep each answer under ${MAX_CORRECTION_TEXT} characters.`);
  if (waiting >= MAX_WAITING) problems.push("Several corrections for this report are waiting already. QA looks at those first.");
  return problems;
}

/** Null when QA may decide this. An accepted one can still be rejected, until the corrected report is published. */
export function reportCorrectionDecisionProblem(c: ReportCorrection, decision: "ACCEPTED" | "REJECTED", note: string): string | null {
  if (c.status === "REJECTED" || c.status === "PUBLISHED") return "This request is already closed.";
  if (decision === "ACCEPTED" && c.status === "ACCEPTED") return "This request is already accepted.";
  if (decision === "REJECTED" && note.trim().length < MIN) return `Say why it is rejected (at least ${MIN} characters). Whoever reported it sees this.`;
  return null;
}

export const isWaiting = (c: Pick<ReportCorrection, "status">): boolean => c.status === "OPEN" || c.status === "ACCEPTED";

/** What stands in the way of publishing the corrected copy, besides the usual report checks. */
export function correctedReportProblems(approved: ReportDraft, corrected: ReportDraft, note: string): string[] {
  return [
    ...(corrected.version === approved.version ? ["Nothing is changed yet: correct the report and save it first."] : []),
    ...(note.trim().length < MIN ? [`Tell the customer what changed (at least ${MIN} characters).`] : []),
  ];
}

/** Shown to the customer on the report itself. */
export type ReportCorrectionNote = { at: string; version: number; text: string };
