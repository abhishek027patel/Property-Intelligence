import { Router } from "express";
import { z } from "zod";
import type { OpsJob } from "../../domain/operations.ts";
import { param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { conflict, notFound } from "../../http/problem.ts";
import { newEvent, type DomainEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";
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
};

/** Applies an action and persists it with its event. Shared by the ops API and the inspector submit endpoint. */
export async function runJobAction(
  jobs: AggregateStore<OpsJob>,
  jobId: string,
  action: Action,
  actor: Actor,
  correlationId: string | null,
): Promise<OpsJob> {
  const stored = await jobs.get(jobId);
  if (!stored) throw notFound(`Job ${jobId}`);
  const result = apply(stored.data, action, actor.id, new Date().toISOString());
  if (!result.ok) throw conflict(result.reason);
  const eventType = EVENT_FOR[action.type];
  const events: DomainEvent[] = eventType
    ? [newEvent(eventType, "operations", jobId, { jobId, propertyId: result.job.propertyId, status: result.job.status, payment: result.job.payment, action: action.type }, correlationId)]
    : [];
  const saved = await jobs.save(jobId, result.job, stored.version, events);
  return saved.data;
}

/** Roles allowed to trigger each action. */
const ROLE_FOR: Record<Action["type"], Actor["role"][]> = {
  MARK_PAID: ["operations", "system"],
  SCHEDULE: ["operations"],
  START: ["inspector", "operations"],
  SUBMIT: ["inspector", "operations"],
  BEGIN_QA: ["qa", "operations"],
  SET_QA: ["qa", "operations"],
  APPROVE: ["qa", "operations"],
  RETURN_TO_INSPECTOR: ["qa", "operations"],
  DELIVER: ["operations"],
  CANCEL: ["operations"],
  MARK_REFUNDED: ["operations", "system"],
};

export function operationsRouter(deps: { jobs: AggregateStore<OpsJob> }) {
  const router = Router();
  const staff = requireRole("operations", "qa");

  router.get("/v1/ops/jobs", staff, async (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const all = (await deps.jobs.list()).map((s) => s.data);
    res.json(status ? all.filter((j) => j.status === status) : all);
  });

  router.get("/v1/ops/jobs/:jobId", staff, async (req, res) => {
    const job = await deps.jobs.get(param(req, "jobId"));
    if (!job) throw notFound(`Job ${param(req, "jobId")}`);
    res.json(job.data);
  });

  router.post("/v1/ops/jobs/:jobId/actions", async (req, res) => {
    const action = parse(actionSchema, req.body);
    const actor = res.locals.actor as Actor;
    if (!ROLE_FOR[action.type].includes(actor.role)) {
      res.status(403).type("application/problem+json").json({ type: "about:blank", title: "Not allowed for this role", status: 403 });
      return;
    }
    res.json(await runJobAction(deps.jobs, param(req, "jobId"), action, actor, res.locals.correlationId));
  });

  return router;
}
