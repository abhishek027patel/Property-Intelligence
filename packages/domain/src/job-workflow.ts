/**
 * Inspection job workflow (SSOT A.9 states, A.29 payment-before-inspection, 130.22 status board).
 * Pure functions: the UI asks what is allowed and applies the returned job. Intended to move to the
 * Inspection service unchanged.
 */
import type { JobStatus, OpsJob, QaDecision } from "./operations.ts";

export type Action =
  | { type: "SCHEDULE"; inspectorId: string; scheduledAt: string }
  | { type: "MARK_PAID" }
  | { type: "START" }
  | { type: "SUBMIT" }
  | { type: "BEGIN_QA" }
  | { type: "SET_QA"; findingId: string; decision: QaDecision; note: string }
  | { type: "APPROVE" }
  | { type: "RETURN_TO_INSPECTOR"; reason: string }
  | { type: "DELIVER" }
  | { type: "CANCEL"; reason: string }
  | { type: "MARK_REFUNDED" }
  /** Refund decided after delivery (dispute outcome, SSOT 90). The job stays delivered; payment moves to refund pending. */
  | { type: "START_REFUND"; reason: string };

export type Result = { ok: true; job: OpsJob } | { ok: false; reason: string };

const CANCELLABLE: JobStatus[] = ["REQUESTED", "SCHEDULED"];

function fail(reason: string): Result {
  return { ok: false, reason };
}

function withAudit(job: OpsJob, actor: string, action: string, at: string, patch: Partial<OpsJob>): Result {
  return { ok: true, job: { ...job, ...patch, audit: [...job.audit, { at, actor, action }] } };
}

export function qaComplete(job: OpsJob): boolean {
  return job.qa.length > 0 && job.qa.every((f) => f.decision === "APPROVED");
}

/** Apply an action. `actor` and `at` are recorded in the audit trail. */
export function apply(job: OpsJob, action: Action, actor: string, at: string): Result {
  switch (action.type) {
    case "MARK_PAID":
      if (job.payment !== "PENDING") return fail("Payment is not pending.");
      // The link can still be paid after a cancellation: the money is due back at once.
      if (job.status === "CANCELLED") return withAudit(job, actor, "Payment received after cancellation; refund due", at, { payment: "REFUND_PENDING" });
      return withAudit(job, actor, "Payment recorded", at, { payment: "PAID" });

    case "SCHEDULE":
      if (job.status !== "REQUESTED" && job.status !== "SCHEDULED") return fail("Only requested or scheduled jobs can be (re)scheduled.");
      if (job.payment !== "PAID") return fail("Take payment before scheduling an inspection.");
      if (!action.inspectorId) return fail("Choose an inspector.");
      if (!action.scheduledAt || Number.isNaN(Date.parse(action.scheduledAt))) return fail("Choose a valid date and time.");
      if (Date.parse(action.scheduledAt) < Date.parse(at)) return fail("The inspection time is in the past.");
      return withAudit(job, actor, `Scheduled with ${action.inspectorId} for ${action.scheduledAt}`, at, {
        status: "SCHEDULED",
        inspectorId: action.inspectorId,
        scheduledAt: action.scheduledAt,
      });

    case "START":
      if (job.status !== "SCHEDULED") return fail("Only scheduled jobs can start.");
      return withAudit(job, actor, "Inspection started", at, { status: "IN_PROGRESS" });

    case "SUBMIT":
      if (job.status !== "IN_PROGRESS") return fail("Only jobs in progress can be submitted.");
      return withAudit(job, actor, "Inspection submitted", at, { status: "SUBMITTED", ...(job.returned ? { returned: null } : {}) });

    case "BEGIN_QA":
      if (job.status !== "SUBMITTED") return fail("QA starts after the inspector submits.");
      return withAudit(job, actor, "QA review started", at, {
        status: "QA_REVIEW",
        qa: job.qa.map((f) => ({ ...f, decision: "PENDING", note: "" })),
      });

    case "SET_QA": {
      if (job.status !== "QA_REVIEW") return fail("Findings can only be reviewed during QA.");
      const finding = job.qa.find((f) => f.findingId === action.findingId);
      if (!finding) return fail("Unknown finding.");
      if (action.decision === "CHANGES_REQUESTED" && action.note.trim() === "") return fail("Say what needs to change.");
      return withAudit(job, actor, `QA ${action.decision.toLowerCase().replace("_", " ")}: ${action.findingId}`, at, {
        qa: job.qa.map((f) => (f.findingId === action.findingId ? { ...f, decision: action.decision, note: action.note.trim() } : f)),
      });
    }

    case "APPROVE":
      if (job.status !== "QA_REVIEW") return fail("Only jobs in QA review can be approved.");
      if (!qaComplete(job)) return fail("Approve every finding first.");
      return withAudit(job, actor, "Report approved", at, { status: "APPROVED" });

    case "RETURN_TO_INSPECTOR":
      if (job.status !== "QA_REVIEW") return fail("Only jobs in QA review can be returned.");
      if (!job.qa.some((f) => f.decision === "CHANGES_REQUESTED")) return fail("Request changes on at least one finding first.");
      if (action.reason.trim() === "") return fail("Add a reason for the inspector.");
      return withAudit(job, actor, `Returned to inspector: ${action.reason.trim()}`, at, { status: "IN_PROGRESS", returned: { at, reason: action.reason.trim() } });

    case "DELIVER":
      if (job.status !== "APPROVED") return fail("Only approved reports can be delivered.");
      return withAudit(job, actor, "Report delivered to customer", at, { status: "DELIVERED" });

    case "CANCEL":
      if (!CANCELLABLE.includes(job.status)) return fail("Jobs can only be cancelled before the inspection starts.");
      if (action.reason.trim() === "") return fail("Add a cancellation reason.");
      return withAudit(job, actor, `Cancelled: ${action.reason.trim()}`, at, {
        status: "CANCELLED",
        payment: job.payment === "PAID" ? "REFUND_PENDING" : job.payment,
      });

    case "START_REFUND":
      if (job.payment !== "PAID") return fail("Only paid jobs can be refunded.");
      if (action.reason.trim() === "") return fail("Add the reason for the refund.");
      return withAudit(job, actor, `Refund approved: ${action.reason.trim()}`, at, { payment: "REFUND_PENDING" });

    case "MARK_REFUNDED":
      if (job.payment !== "REFUND_PENDING") return fail("No refund is pending.");
      return withAudit(job, actor, "Refund completed", at, { payment: "REFUNDED" });
  }
}

/** What the job waits for and who does it, for staff who have no action on it themselves. Null when nothing is left to do. */
export function waitingFor(job: OpsJob): string | null {
  if (job.payment === "REFUND_PENDING") return "Waiting for operations to complete the refund.";
  switch (job.status) {
    case "REQUESTED":
      return job.payment === "PENDING" ? "Waiting for the customer's payment." : "Waiting for operations to schedule the inspection.";
    case "SCHEDULED":
      return "Waiting for the inspector to start the inspection.";
    case "IN_PROGRESS":
      return job.returned ? "Waiting for the inspector to correct the inspection and submit it again." : "Waiting for the inspector to submit the inspection.";
    case "SUBMITTED":
      return "Waiting for QA to start the review.";
    case "QA_REVIEW":
      return "Waiting for QA to finish the review and approve the report.";
    case "APPROVED":
      return "Waiting for operations to deliver the report.";
    case "DELIVERED":
    case "CANCELLED":
      return null;
  }
}

/** Primary next actions to show for a job, in order. */
export function availableActions(job: OpsJob): Action["type"][] {
  const actions: Action["type"][] = [];
  if (job.payment === "PENDING" && job.status !== "CANCELLED") actions.push("MARK_PAID");
  if (job.payment === "REFUND_PENDING") actions.push("MARK_REFUNDED");
  switch (job.status) {
    case "REQUESTED":
      actions.push("SCHEDULE", "CANCEL");
      break;
    case "SCHEDULED":
      actions.push("START", "SCHEDULE", "CANCEL");
      break;
    case "IN_PROGRESS":
      actions.push("SUBMIT");
      break;
    case "SUBMITTED":
      actions.push("BEGIN_QA");
      break;
    case "QA_REVIEW":
      actions.push("APPROVE", "RETURN_TO_INSPECTOR");
      break;
    case "APPROVED":
      actions.push("DELIVER");
      break;
  }
  return actions;
}
