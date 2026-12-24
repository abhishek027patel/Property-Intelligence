import { randomInt } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { OpsJob } from "../../domain/operations.ts";
import { addMessage, advanceStage, customerView, newCase, recordOutcome, setStatus, type CaseResult, type SupportCase } from "../../domain/support.ts";
import { actorCan, param, parse, requirePermission, requireRole, type Actor } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";
import { runJobAction } from "../operations/operations-module.ts";

/** Support and disputes (SSOT 90, 140.4). Customers see their own cases without internal notes. */

const createSchema = z.object({
  kind: z.enum(["QUESTION", "COMPLAINT", "DISPUTE"]),
  subject: z.string().max(140),
  text: z.string().max(4000),
  jobId: z.string().max(40).nullable().default(null),
});
const messageSchema = z.object({ text: z.string().max(4000), internal: z.boolean().default(false) });
const statusSchema = z.object({ status: z.enum(["OPEN", "WAITING_ON_CUSTOMER", "IN_PROGRESS", "RESOLVED", "CLOSED"]) });
const stageSchema = z.object({ stage: z.enum(["EVIDENCE_COLLECTION", "PROVIDER_RESPONSE", "PLATFORM_REVIEW", "REINSPECTION", "RESOLUTION", "CLOSED"]) });
const outcomeSchema = z.object({ kind: z.enum(["REFUND", "CORRECTION", "WARRANTY", "NO_ACTION"]), note: z.string().max(2000) });

function unwrap(r: CaseResult): SupportCase {
  if (!r.ok) throw new ProblemError(409, "conflict", "Not allowed for this case", r.reason);
  return r.value;
}

export function supportRouter(deps: { cases: AggregateStore<SupportCase>; jobs: AggregateStore<OpsJob> }) {
  const router = Router();
  const staff = requirePermission("support.handle");

  async function load(id: string) {
    const stored = await deps.cases.get(id);
    if (!stored) throw notFound(`Case ${id}`);
    return stored;
  }
  async function save(id: string, next: SupportCase, version: number, action: string, before: unknown, res: Parameters<typeof auditDetail>[0]) {
    const saved = await deps.cases.save(id, next, version, [newEvent("SupportCaseUpdated", "support", id, { caseId: id, status: next.status, stage: next.stage }, res.locals.correlationId)]);
    auditDetail(res, { action, entityType: "case", entityId: id, before, after: { status: next.status, stage: next.stage, outcome: next.outcome?.kind ?? null } });
    return saved.data;
  }

  /* ---------- customer ---------- */

  router.get("/v1/me/cases", requireRole("customer"), async (_req, res) => {
    const actor = res.locals.actor as Actor;
    res.json((await deps.cases.find({ customerId: actor.id })).map((c) => c.data).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(customerView));
  });

  router.post("/v1/me/cases", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const body = parse(createSchema, req.body);
    let propertyId: string | null = null;
    if (body.jobId) {
      const job = await deps.jobs.get(body.jobId);
      if (!job || job.data.customerId !== actor.id) throw notFound(`Job ${body.jobId}`);
      propertyId = job.data.propertyId;
    }
    let id = "";
    do id = `CASE-${randomInt(10_000, 1_000_000)}`;
    while (await deps.cases.get(id));
    const created = unwrap(newCase({ id, kind: body.kind, subject: body.subject, text: body.text, customerId: actor.id, customerName: actor.name, propertyId, jobId: body.jobId ?? null, at: new Date().toISOString() }));
    await deps.cases.save(id, created, 0, [newEvent("SupportCaseOpened", "support", id, { caseId: id, kind: created.kind, jobId: created.jobId }, res.locals.correlationId)]);
    auditDetail(res, { action: `${created.kind.toLowerCase()} opened`, entityType: "case", entityId: id, after: { kind: created.kind, jobId: created.jobId } });
    res.status(201).json(customerView(created));
  });

  router.get("/v1/me/cases/:caseId", requireRole("customer"), async (req, res) => {
    const c = await load(param(req, "caseId"));
    if (c.data.customerId !== (res.locals.actor as Actor).id) throw notFound(`Case ${c.id}`);
    res.json(customerView(c.data));
  });

  router.post("/v1/me/cases/:caseId/messages", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const c = await load(param(req, "caseId"));
    if (c.data.customerId !== actor.id) throw notFound(`Case ${c.id}`);
    const { text } = parse(messageSchema, req.body);
    const next = unwrap(addMessage(c.data, { at: new Date().toISOString(), from: "customer", author: actor.name, text, internal: false }));
    res.json(customerView(await save(c.id, next, c.version, "Customer replied", { status: c.data.status }, res)));
  });

  /* ---------- staff ---------- */

  router.get("/v1/admin/cases", staff, async (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const kind = typeof req.query.kind === "string" ? req.query.kind : null;
    res.json(
      (await deps.cases.find({ ...(status ? { status } : {}), ...(kind ? { kind } : {}) }))
        .map((c) => c.data)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    );
  });

  router.get("/v1/admin/cases/:caseId", staff, async (req, res) => {
    res.json((await load(param(req, "caseId"))).data);
  });

  router.post("/v1/admin/cases/:caseId/messages", staff, async (req, res) => {
    const actor = res.locals.actor as Actor;
    const c = await load(param(req, "caseId"));
    const { text, internal } = parse(messageSchema, req.body);
    const next = unwrap(addMessage(c.data, { at: new Date().toISOString(), from: "staff", author: actor.name, text, internal: internal ?? false }));
    res.json(await save(c.id, next, c.version, internal ? "Internal note added" : "Staff replied", { status: c.data.status }, res));
  });

  router.put("/v1/admin/cases/:caseId/status", staff, async (req, res) => {
    const c = await load(param(req, "caseId"));
    const { status } = parse(statusSchema, req.body);
    res.json(await save(c.id, unwrap(setStatus(c.data, status, new Date().toISOString())), c.version, `Status set to ${status}`, { status: c.data.status }, res));
  });

  router.put("/v1/admin/cases/:caseId/stage", requirePermission("disputes.resolve"), async (req, res) => {
    const c = await load(param(req, "caseId"));
    const { stage } = parse(stageSchema, req.body);
    res.json(await save(c.id, unwrap(advanceStage(c.data, stage, new Date().toISOString())), c.version, `Dispute moved to ${stage}`, { stage: c.data.stage }, res));
  });

  /** Dispute outcome. A refund outcome also moves the job's payment to "refund pending" for operations to pay out. */
  router.post("/v1/admin/cases/:caseId/outcome", requirePermission("disputes.resolve"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const c = await load(param(req, "caseId"));
    const body = parse(outcomeSchema, req.body);
    const next = unwrap(recordOutcome(c.data, { kind: body.kind, note: body.note, decidedBy: actor.name }, new Date().toISOString()));
    if (body.kind === "REFUND") {
      if (!c.data.jobId) throw conflict("This case is not linked to a job.");
      if (!actorCan(actor, "disputes.resolve")) throw new ProblemError(403, "forbidden", "Not allowed");
      // Tried again after the case itself failed to save: the refund already started then.
      const started = (await deps.jobs.get(c.data.jobId))?.data.audit.some((a) => a.action.startsWith(`Refund approved: Dispute ${c.id}:`));
      if (!started) await runJobAction(deps.jobs, c.data.jobId, { type: "START_REFUND", reason: `Dispute ${c.id}: ${body.note.slice(0, 200)}` }, actor, res.locals.correlationId);
    }
    res.json(await save(c.id, next, c.version, `Dispute outcome: ${body.kind}`, { status: c.data.status, stage: c.data.stage }, res));
  });

  return router;
}
