import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { COST_UNITS, costItemProblems, DESIGN_PARTS, type CostItem, type CostItemInput } from "../../domain/cost-library.ts";
import { param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";

const inputSchema = z.object({
  title: z.string().max(120),
  system: z.enum(["Structure", "Electrical", "Plumbing", "Interior", "Exterior", "Documents"]),
  unit: z.enum(COST_UNITS),
  minPerUnit: z.number().positive(),
  maxPerUnit: z.number().positive(),
  cities: z.array(z.string().trim().min(2).max(60)).max(40),
  assumptions: z.string().max(600),
  exclusions: z.string().max(600),
  confidence: z.enum(["LOW", "MEDIUM", "HIGH"]),
  source: z.string().max(300),
  active: z.boolean(),
  design: z.enum(DESIGN_PARTS as [string, ...string[]]).nullable().optional(),
});

/**
 * Cost library (SSOT 14): report editors read it to estimate findings; platform admins keep it. Items are never
 * deleted, only made inactive, so every published estimate's basis still makes sense later.
 */
export function costLibraryRouter(deps: { items: AggregateStore<CostItem> }) {
  const router = Router();

  const check = (input: CostItemInput) => {
    const problems = costItemProblems(input);
    if (problems.length) throw new ProblemError(422, "invalid-cost-item", "The cost item is not complete", problems.join(" "), problems.map((message) => ({ field: "item", code: "invalid", message })));
  };

  router.get("/v1/admin/cost-library", requirePermission("reports.edit", "settings.manage"), async (_req, res) => {
    const all = await deps.items.list();
    res.json({ items: all.map((s) => ({ ...s.data, version: s.version })).sort((a, b) => a.system.localeCompare(b.system) || a.title.localeCompare(b.title)) });
  });

  router.post("/v1/admin/cost-library", requirePermission("settings.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const input = parse(inputSchema, req.body) as CostItemInput;
    check(input);
    const id = `COST-${randomUUID().slice(0, 8).toUpperCase()}`;
    const item: CostItem = { ...input, id, title: input.title.trim(), updatedAt: new Date().toISOString(), updatedBy: actor.name };
    const saved = await deps.items.save(id, item, 0, [newEvent("CostItemCreated", "costs", id, { system: item.system, unit: item.unit }, res.locals.correlationId)]);
    auditDetail(res, { action: "Cost library item added", entityType: "cost-item", entityId: id, after: { title: item.title, min: item.minPerUnit, max: item.maxPerUnit, unit: item.unit } });
    res.status(201).setHeader("etag", `"${saved.version}"`).json({ ...saved.data, version: saved.version });
  });

  router.put("/v1/admin/cost-library/:itemId", requirePermission("settings.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const id = param(req, "itemId");
    const current = await deps.items.get(id);
    if (!current) throw notFound(`Cost item ${id}`);
    const ifMatch = Number(/^"?(\d+)"?$/.exec(req.header("if-match") ?? "")?.[1] ?? NaN);
    if (!Number.isInteger(ifMatch)) throw new ProblemError(428, "if-match-required", "If-Match header is required");
    if (ifMatch !== current.version) throw new ProblemError(412, "stale", "Someone else changed this item", "Reload and try again.");
    const input = parse(inputSchema, req.body) as CostItemInput;
    check(input);
    const next: CostItem = { ...input, id, title: input.title.trim(), updatedAt: new Date().toISOString(), updatedBy: actor.name };
    const saved = await deps.items.save(id, next, current.version, [newEvent("CostItemUpdated", "costs", id, { active: next.active }, res.locals.correlationId)]);
    auditDetail(res, {
      action: next.active === current.data.active ? "Cost library item changed" : next.active ? "Cost library item reactivated" : "Cost library item retired",
      entityType: "cost-item",
      entityId: id,
      before: { min: current.data.minPerUnit, max: current.data.maxPerUnit, active: current.data.active },
      after: { min: next.minPerUnit, max: next.maxPerUnit, active: next.active },
    });
    res.setHeader("etag", `"${saved.version}"`).json({ ...saved.data, version: saved.version });
  });

  return router;
}
