import { Router } from "express";
import { z } from "zod";
import { approveAndPublish, editDraft, newDraftFrom, returnToDraft, submitForReview, type ChecklistResult, type ChecklistVersion, type ChecklistVersionItem } from "../../domain/checklists.ts";
import { param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import { saveTogether, type AggregateStore } from "../../platform/store.ts";

/**
 * Checklist & taxonomy (SSOT 23, 140.4): versioned checklists with the Property Condition Taxonomy. Platform admins
 * draft and submit; a second person with checklists.approve (engineer review) approves, which publishes it.
 */

const taxonomySchema = z.object({
  defectCategory: z.string().trim().max(120),
  typicalSeverity: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]),
  evidenceRequirement: z.string().trim().max(500),
  recommendedAction: z.string().trim().max(500),
  escalationCriteria: z.string().trim().max(500),
  professionalReview: z.boolean(),
  reinspection: z.boolean(),
});
const itemSchema: z.ZodType<ChecklistVersionItem> = z.object({
  id: z.string().trim().max(10),
  category: z.enum(["Structure", "Electrical", "Plumbing", "Interior", "Exterior"]),
  label: z.string().trim().max(160),
  guidance: z.string().trim().max(1000),
  measurement: z.object({ label: z.string().trim().max(60), unit: z.string().trim().max(20) }).optional(),
  taxonomy: taxonomySchema.nullable(),
});
const editSchema = z.object({ title: z.string().trim().min(3).max(120), items: z.array(itemSchema).max(200), changeNote: z.string().trim().max(1000) });

function unwrap(r: ChecklistResult): ChecklistVersion {
  if (!r.ok) throw new ProblemError(409, "conflict", "Not allowed for this checklist", r.reason);
  return r.value;
}

export function checklistsRouter(deps: { checklists: AggregateStore<ChecklistVersion> }) {
  const router = Router();
  const view = requirePermission("checklists.manage", "checklists.approve", "jobs.view");
  const manage = requirePermission("checklists.manage");
  const approve = requirePermission("checklists.approve");

  async function load(id: string) {
    const v = await deps.checklists.get(id);
    if (!v) throw notFound(`Checklist ${id}`);
    return v;
  }
  async function save(id: string, next: ChecklistVersion, version: number, action: string, before: unknown, res: Parameters<typeof auditDetail>[0]) {
    const saved = await deps.checklists.save(id, next, version, [newEvent("ChecklistChanged", "inspection", id, { checklistId: id, status: next.status }, res.locals.correlationId)]);
    auditDetail(res, { action, entityType: "checklist", entityId: id, before, after: { status: next.status, items: next.items.length } });
    return { ...saved.data, recordVersion: saved.version };
  }

  router.get("/v1/admin/checklists", view, async (_req, res) => {
    res.json(
      (await deps.checklists.list())
        .map((c) => c.data)
        .sort((a, b) => a.family.localeCompare(b.family) || b.version - a.version)
        .map(({ items, ...rest }) => ({ ...rest, itemCount: items.length })),
    );
  });

  router.get("/v1/admin/checklists/:checklistId", view, async (req, res) => {
    const v = await load(param(req, "checklistId"));
    res.json({ ...v.data, recordVersion: v.version });
  });

  router.post("/v1/admin/checklists/:checklistId/new-version", manage, async (req, res) => {
    const base = await load(param(req, "checklistId"));
    const all = (await deps.checklists.list()).map((c) => c.data);
    if (all.some((c) => c.family === base.data.family && (c.status === "DRAFT" || c.status === "IN_REVIEW"))) {
      throw new ProblemError(409, "draft-exists", "A draft already exists", "Finish or return the existing draft first.");
    }
    const draft = newDraftFrom(base.data, (res.locals.actor as Actor).id, all);
    const saved = await deps.checklists.save(draft.id, draft, 0);
    auditDetail(res, { action: `Checklist draft ${draft.id} started from ${base.id}`, entityType: "checklist", entityId: draft.id, after: { status: "DRAFT" } });
    res.status(201).json({ ...saved.data, recordVersion: saved.version });
  });

  router.put("/v1/admin/checklists/:checklistId", manage, async (req, res) => {
    const v = await load(param(req, "checklistId"));
    const body = parse(editSchema, req.body);
    if (v.data.author !== (res.locals.actor as Actor).id) throw new ProblemError(403, "forbidden", "Only the author edits a draft");
    res.json(await save(v.id, unwrap(editDraft(v.data, body)), v.version, "Checklist draft edited", { items: v.data.items.length }, res));
  });

  router.post("/v1/admin/checklists/:checklistId/submit", manage, async (req, res) => {
    const v = await load(param(req, "checklistId"));
    res.json(await save(v.id, unwrap(submitForReview(v.data, new Date().toISOString())), v.version, "Checklist submitted for review", { status: v.data.status }, res));
  });

  router.post("/v1/admin/checklists/:checklistId/return", approve, async (req, res) => {
    const v = await load(param(req, "checklistId"));
    res.json(await save(v.id, unwrap(returnToDraft(v.data)), v.version, "Checklist returned to draft", { status: v.data.status }, res));
  });

  router.post("/v1/admin/checklists/:checklistId/approve", approve, async (req, res) => {
    const v = await load(param(req, "checklistId"));
    const all = await deps.checklists.list();
    const result = approveAndPublish(v.data, (res.locals.actor as Actor).id, new Date().toISOString(), all.map((c) => c.data));
    if (!result.ok) throw new ProblemError(409, "conflict", "Cannot approve", result.reason);
    // Together: there is never a moment, or a failure, with no published version or with two.
    await saveTogether([
      ...result.retired.flatMap((r) => all.filter((c) => c.id === r.id).map((stored) => deps.checklists.change(r.id, r, stored.version))),
      deps.checklists.change(v.id, result.value, v.version, [newEvent("ChecklistChanged", "inspection", v.id, { checklistId: v.id, status: result.value.status }, res.locals.correlationId)]),
    ]);
    auditDetail(res, { action: `Checklist ${v.id} approved and published`, entityType: "checklist", entityId: v.id, before: { status: v.data.status }, after: { status: result.value.status, items: result.value.items.length } });
    res.json({ ...result.value, recordVersion: v.version + 1 });
  });

  return router;
}
