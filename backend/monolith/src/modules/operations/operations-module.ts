import { pageParams, setNextCursor } from "../../http/paging.ts";
import { Router } from "express";
import { z } from "zod";
import type { OpsJob } from "../../domain/operations.ts";
import { actorCan, param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import { jobActionPermission } from "../../domain/access.ts";
import { schedulingProblems, type InspectorProfile } from "../../domain/inspectors.ts";
import { auditDetail } from "../../platform/audit.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { newEvent, type DomainEvent } from "../../platform/events.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import { OPEN_STATUSES } from "../../domain/metrics.ts";
import { RECENT_DAYS } from "../../domain/operations.ts";
import { apply, type Action } from "./workflow.ts";

/** Operations/Inspection job workflow (SSOT A.9, Phase 19). Rules live in workflow.ts (tested). */

const iso = z.string().datetime({ offset: true });
export const actionSchema: z.ZodType<Action> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("SCHEDULE"), inspectorId: z.string().min(1), scheduledAt: iso }),
  z.object({ type: z.literal("SET_QA"), findingId: z.string().min(1), decision: z.enum(["PENDING", "APPROVED", "CHANGES_REQUESTED"]), note: z.string().max(2000) }),
  z.object({ type: z.literal("RETURN_TO_INSPECTOR"), reason: z.string().max(2000) }),
  z.object({ type: z.literal("CANCEL"), reason: z.string().max(2000) }),
  z.object({ type: z.literal("MARK_PAID") }),
  z.object({ type: z.literal("START") }),
  z.object({ type: z.literal("SUBMIT") }),
  z.object({ type: z.literal("BEGIN_QA") }),
  z.object({ type: z.literal("APPROVE") }),
  z.object({ type: z.literal("DELIVER") }),
  z.object({ type: z.literal("MARK_REFUNDED") }),
  z.object({ type: z.literal("START_REFUND"), reason: z.string().max(2000) }),
]);

/** Which workflow actions produce which business events (SSOT 49). */
const EVENT_FOR: Partial<Record<Action["type"], string>> = {
  MARK_PAID: "PaymentCaptured",
  SCHEDULE: "InspectionScheduled",
  START: "InspectionStarted",
  SUBMIT: "InspectionSubmitted",
  BEGIN_QA: "QaReviewStarted",
  SET_QA: "FindingReviewed",
  APPROVE: "ReportApproved",
  RETURN_TO_INSPECTOR: "InspectionReturned",
  DELIVER: "ReportDelivered",
  CANCEL: "InspectionCancelled",
  MARK_REFUNDED: "RefundCompleted",
  START_REFUND: "RefundApproved",
};

/** Applies an action and persists it with its event. Shared by the ops API and the inspector submit endpoint. */
export async function runJobAction(
  jobs: AggregateStore<OpsJob>,
  jobId: string,
  action: Action,
  actor: Actor,
  correlationId: string | null,
  /** Saved together with the action, in the same transaction. */
  patch: Partial<OpsJob> = {},
): Promise<OpsJob> {
  const stored = await jobs.get(jobId);
  if (!stored) throw notFound(`Job ${jobId}`);
  const result = apply(stored.data, action, actor.id, new Date().toISOString());
  if (!result.ok) throw conflict(result.reason);
  // Paid after a cancellation: the customer must not read "payment received", the money goes back.
  const eventType = action.type === "MARK_PAID" && result.job.payment === "REFUND_PENDING" ? "RefundApproved" : EVENT_FOR[action.type];
  const events: DomainEvent[] = eventType
    ? [newEvent(eventType, "operations", jobId, { jobId, propertyId: result.job.propertyId, status: result.job.status, payment: result.job.payment, action: action.type }, correlationId)]
    : [];
  const saved = await jobs.save(jobId, { ...result.job, ...patch }, stored.version, events);
  return saved.data;
}

export function operationsRouter(deps: {
  jobs: AggregateStore<OpsJob>;
  inspectors: AggregateStore<InspectorProfile>;
  /** Open report checks for a job (empty = ready to approve). */
  reportReadiness: (jobId: string) => Promise<string[]>;
  /** For DELIVER: build what the customer will see; returns the step that saves it (null = nothing to publish). */
  prepareDelivery?: (job: OpsJob) => Promise<null | (() => Promise<void>)>;
  /** For SCHEDULE: puts the job in the assigned inspector's app (shown there once the job itself is saved). */
  prepareSchedule?: (job: OpsJob) => Promise<void>;
  /** After CANCEL (best effort): the customer can no longer pay. */
  onCancelled?: (job: OpsJob) => Promise<void>;
}) {
  const router = Router();
  const staff = requirePermission("jobs.view");

  router.get("/v1/ops/jobs", staff, async (req, res) => {
    if (req.query.view === "current") {
      // Everything staff may still have to act on, however many, plus recent finished jobs. Never cut off by a page.
      const since = { field: "requestedAt", at: new Date(Date.now() - RECENT_DAYS * 86_400_000).toISOString() };
      const [open, refunds, recent] = await Promise.all([
        Promise.all(OPEN_STATUSES.map((status) => findEvery(deps.jobs, { status }))),
        findEvery(deps.jobs, { payment: "REFUND_PENDING" }),
        Promise.all((["DELIVERED", "CANCELLED"] as const).map((status) => findEvery(deps.jobs, { status }, since))),
      ]);
      const rows = new Map([...open.flat(), ...refunds, ...recent.flat()].map((j) => [j.id, j.data]));
      res.json([...rows.values()].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)));
      return;
    }
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const page = pageParams(req);
    const rows = await deps.jobs.find(status ? { status } : {}, page);
    setNextCursor(res, rows, page);
    res.json(rows.map((s) => s.data));
  });

  router.get("/v1/ops/jobs/:jobId", staff, async (req, res) => {
    const job = await deps.jobs.get(param(req, "jobId"));
    if (!job) throw notFound(`Job ${param(req, "jobId")}`);
    res.json(job.data);
  });

  /** Internal notes (staff only, never shown to customers). Last write wins; every change is audited. */
  router.put("/v1/ops/jobs/:jobId/notes", staff, async (req, res) => {
    const jobId = param(req, "jobId");
    const { internalNotes } = parse(z.object({ internalNotes: z.string().max(5000) }), req.body);
    const stored = await deps.jobs.get(jobId);
    if (!stored) throw notFound(`Job ${jobId}`);
    const saved = await deps.jobs.save(jobId, { ...stored.data, internalNotes }, stored.version);
    auditDetail(res, { action: "Internal notes changed", entityType: "job", entityId: jobId, before: { internalNotes: stored.data.internalNotes }, after: { internalNotes } });
    res.json(saved.data);
  });

  router.post("/v1/ops/jobs/:jobId/actions", async (req, res) => {
    const action = parse(actionSchema, req.body);
    const actor = res.locals.actor as Actor;
    const needed = jobActionPermission[action.type];
    if (!actorCan(actor, needed)) throw new ProblemError(403, "forbidden", "Not allowed for this role", `Needs ${needed}.`);
    if (action.type === "MARK_PAID" || action.type === "MARK_REFUNDED") {
      throw new ProblemError(422, "record-the-money", "Record the payment or refund itself", "Use /v1/admin/payments with the amount, method and reference. The job follows.");
    }
    if (action.type === "SUBMIT") {
      throw new ProblemError(422, "submit-the-inspection", "Submit the inspection itself", "Use /v1/inspector/jobs/{jobId}/submit, which checks that it is complete. The job follows.");
    }
    const jobId = param(req, "jobId");
    if (!actorCan(actor, "jobs.view")) {
      // Inspectors act only on jobs assigned to them (SSOT 140.3).
      const job = await deps.jobs.get(jobId);
      const own = job?.data.inspectorId ? await deps.inspectors.get(job.data.inspectorId) : null;
      if (!own || (own.data.id !== actor.id && own.data.userId !== actor.id)) throw new ProblemError(403, "forbidden", "Not your job");
    }
    if (action.type === "SCHEDULE") {
      const inspector = await deps.inspectors.get(action.inspectorId);
      if (!inspector) throw new ProblemError(422, "unknown-inspector", "Unknown inspector", `No inspector ${action.inspectorId}.`);
      const job = await deps.jobs.get(jobId);
      if (!job) throw notFound(`Job ${jobId}`);
      // Only this inspector's booked and running jobs can clash with the slot.
      const booked = await Promise.all(["SCHEDULED", "IN_PROGRESS"].map((status) => deps.jobs.find({ inspectorId: action.inspectorId, status })));
      const problems = schedulingProblems(inspector.data, job.data, action.scheduledAt, booked.flat().map((j) => j.data));
      if (problems.length > 0) {
        throw new ProblemError(422, "cannot-schedule", "Inspector cannot take this slot", problems[0], problems.map((message) => ({ field: "inspectorId", code: "unavailable", message })));
      }
    }
    if (action.type === "APPROVE") {
      // SSOT 140.4: a report is approved only when its draft passes every readiness check.
      const problems = await deps.reportReadiness(jobId);
      if (problems.length > 0) {
        throw new ProblemError(422, "report-not-ready", "Report is not ready to approve", `${problems.length} check(s) open.`, problems.map((message) => ({ field: "report", code: "not-ready", message })));
      }
    }
    const before = await deps.jobs.get(jobId);
    // What other parts need is saved first, once the action is known to be allowed. The job, and with it the message to
    // the customer or inspector, comes last: if anything fails, the same action again does all of it.
    if (before && (action.type === "DELIVER" || action.type === "SCHEDULE")) {
      const allowed = apply(before.data, action, actor.id, new Date().toISOString());
      if (!allowed.ok) throw conflict(allowed.reason);
      if (action.type === "SCHEDULE") await deps.prepareSchedule?.(allowed.job);
      else await (await deps.prepareDelivery?.(before.data))?.();
    }
    const after = await runJobAction(deps.jobs, jobId, action, actor, res.locals.correlationId);
    if (action.type === "CANCEL") await deps.onCancelled?.(after);
    auditDetail(res, {
      action: `Job action ${action.type}`,
      entityType: "job",
      entityId: jobId,
      before: before ? { status: before.data.status, payment: before.data.payment, inspectorId: before.data.inspectorId, scheduledAt: before.data.scheduledAt } : null,
      after: { status: after.status, payment: after.payment, inspectorId: after.inspectorId, scheduledAt: after.scheduledAt, action },
    });
    res.json(after);
  });

  return router;
}
