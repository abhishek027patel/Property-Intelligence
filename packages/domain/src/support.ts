/**
 * Support and disputes (SSOT 90, 140.4). Questions and complaints are simple threads; disputes follow the SSOT 90
 * stages: complaint → evidence → provider response → platform review → (re-inspection) → resolution → closed.
 */

export type CaseKind = "QUESTION" | "COMPLAINT" | "DISPUTE";
export type CaseStatus = "OPEN" | "WAITING_ON_CUSTOMER" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
export type DisputeStage = "COMPLAINT" | "EVIDENCE_COLLECTION" | "PROVIDER_RESPONSE" | "PLATFORM_REVIEW" | "REINSPECTION" | "RESOLUTION" | "CLOSED";
export type DisputeOutcome = "REFUND" | "CORRECTION" | "WARRANTY" | "NO_ACTION";

export type CaseMessage = { at: string; from: "customer" | "staff"; author: string; text: string; internal: boolean };

export type SupportCase = {
  id: string;
  kind: CaseKind;
  subject: string;
  customerId: string;
  customerName: string;
  propertyId: string | null;
  jobId: string | null;
  status: CaseStatus;
  stage: DisputeStage | null; // disputes only
  outcome: { kind: DisputeOutcome; note: string; decidedBy: string; at: string } | null;
  messages: CaseMessage[];
  createdAt: string;
  updatedAt: string;
};

/** Customer-facing wording (websites and app). */
export const caseStatusLabel: Record<CaseStatus, string> = { OPEN: "Open", WAITING_ON_CUSTOMER: "Waiting for your reply", IN_PROGRESS: "We are working on it", RESOLVED: "Resolved", CLOSED: "Closed" };
export const caseKindLabel: Record<CaseKind, string> = { QUESTION: "A question", COMPLAINT: "A complaint about our service", DISPUTE: "I disagree with something in my report" };

export const STAGE_ORDER: DisputeStage[] = ["COMPLAINT", "EVIDENCE_COLLECTION", "PROVIDER_RESPONSE", "PLATFORM_REVIEW", "REINSPECTION", "RESOLUTION", "CLOSED"];

export const stageLabel: Record<DisputeStage, string> = {
  COMPLAINT: "Complaint received",
  EVIDENCE_COLLECTION: "Collecting evidence",
  PROVIDER_RESPONSE: "Inspector / provider response",
  PLATFORM_REVIEW: "Platform review",
  REINSPECTION: "Re-inspection",
  RESOLUTION: "Resolution",
  CLOSED: "Closed",
};

export const outcomeLabel: Record<DisputeOutcome, string> = { REFUND: "Refund", CORRECTION: "Report correction", WARRANTY: "Warranty / remedy", NO_ACTION: "No action — explained" };

export type CaseResult = { ok: true; value: SupportCase } | { ok: false; reason: string };
const fail = (reason: string): CaseResult => ({ ok: false, reason });

export function newCase(input: { id: string; kind: CaseKind; subject: string; text: string; customerId: string; customerName: string; propertyId: string | null; jobId: string | null; at: string }): CaseResult {
  if (input.subject.trim().length < 3) return fail("Add a short subject.");
  if (input.text.trim().length < 10) return fail("Describe the issue in a sentence or two.");
  if (input.kind === "DISPUTE" && !input.jobId) return fail("A dispute must be about a specific inspection.");
  return {
    ok: true,
    value: {
      id: input.id, kind: input.kind, subject: input.subject.trim(), customerId: input.customerId, customerName: input.customerName,
      propertyId: input.propertyId, jobId: input.jobId, status: "OPEN", stage: input.kind === "DISPUTE" ? "COMPLAINT" : null, outcome: null,
      messages: [{ at: input.at, from: "customer", author: input.customerName, text: input.text.trim(), internal: false }],
      createdAt: input.at, updatedAt: input.at,
    },
  };
}

/** Replies. A customer reply reopens a case waiting on them; staff replies can be internal notes (never shown to the customer). */
export function addMessage(c: SupportCase, m: CaseMessage): CaseResult {
  if (c.status === "CLOSED") return fail("This case is closed. Open a new request.");
  if (m.text.trim().length === 0) return fail("Write a message.");
  if (m.from === "customer" && m.internal) return fail("Customers cannot add internal notes.");
  const status: CaseStatus = m.from === "customer" ? (c.status === "WAITING_ON_CUSTOMER" || c.status === "RESOLVED" ? "OPEN" : c.status) : m.internal ? c.status : c.status === "OPEN" ? "IN_PROGRESS" : c.status;
  return { ok: true, value: { ...c, status, messages: [...c.messages, { ...m, text: m.text.trim() }], updatedAt: m.at } };
}

export function setStatus(c: SupportCase, status: CaseStatus, at: string): CaseResult {
  if (c.status === "CLOSED") return fail("This case is closed.");
  if (c.kind === "DISPUTE" && (status === "RESOLVED" || status === "CLOSED") && !c.outcome) return fail("Record the dispute outcome before resolving it.");
  return { ok: true, value: { ...c, status, updatedAt: at } };
}

/** Disputes move forward one stage at a time; re-inspection may be skipped. */
export function advanceStage(c: SupportCase, to: DisputeStage, at: string): CaseResult {
  if (c.kind !== "DISPUTE" || !c.stage) return fail("Only disputes have stages.");
  if (c.status === "CLOSED") return fail("This case is closed.");
  const from = STAGE_ORDER.indexOf(c.stage);
  const target = STAGE_ORDER.indexOf(to);
  const skippingReinspection = c.stage === "PLATFORM_REVIEW" && to === "RESOLUTION";
  if (target !== from + 1 && !skippingReinspection) return fail(`Next stage after "${stageLabel[c.stage]}" is "${stageLabel[STAGE_ORDER[from + 1] ?? "CLOSED"]}".`);
  if (to === "CLOSED" && !c.outcome) return fail("Record the outcome before closing the dispute.");
  return { ok: true, value: { ...c, stage: to, status: to === "CLOSED" ? "CLOSED" : "IN_PROGRESS", updatedAt: at } };
}

export function recordOutcome(c: SupportCase, outcome: { kind: DisputeOutcome; note: string; decidedBy: string }, at: string): CaseResult {
  if (c.kind !== "DISPUTE") return fail("Only disputes have an outcome.");
  if (c.stage !== "RESOLUTION") return fail("Move the dispute to the resolution stage first.");
  if (outcome.note.trim().length < 10) return fail("Explain the decision for the customer and the record.");
  return { ok: true, value: { ...c, outcome: { ...outcome, note: outcome.note.trim(), at }, status: "RESOLVED", updatedAt: at } };
}

/** What a customer may see: everything except internal notes. */
export function customerView(c: SupportCase): SupportCase {
  return { ...c, messages: c.messages.filter((m) => !m.internal) };
}
