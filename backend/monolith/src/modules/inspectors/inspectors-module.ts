import { Router } from "express";
import { z } from "zod";
import { workload, type InspectorProfile } from "../../domain/inspectors.ts";
import type { OpsJob } from "../../domain/operations.ts";
import { param, parse, requirePermission } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";

/** Inspectors (SSOT 140.4, 140.8): profiles, cities, availability, workload and quality signals. */

const day = z.string().date();
const profileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  cities: z.array(z.string().trim().min(2).max(60)).min(1).max(20),
  qualifications: z.array(z.string().trim().min(2).max(120)).max(20),
  active: z.boolean(),
  userId: z.string().max(100).nullable(),
  unavailable: z.array(z.object({ from: day, to: day, reason: z.string().max(200) }).refine((u) => u.from <= u.to, "from must not be after to")).max(100),
  dailyCapacity: z.number().int().min(1).max(6),
});

export function inspectorsRouter(deps: { inspectors: AggregateStore<InspectorProfile>; jobs: AggregateStore<OpsJob> }) {
  const router = Router();
  const view = requirePermission("inspectors.view", "jobs.schedule");
  const manage = requirePermission("inspectors.manage");

  router.get("/v1/admin/inspectors", view, async (_req, res) => {
    const inspectors = await deps.inspectors.find({});
    const jobs = await Promise.all(inspectors.map((i) => findEvery(deps.jobs, { inspectorId: i.id })));
    res.json(inspectors.map((i, n) => ({ ...i.data, version: i.version, workload: workload(i.id, jobs[n]!.map((j) => j.data)) })));
  });

  router.get("/v1/admin/inspectors/:inspectorId", view, async (req, res) => {
    const stored = await deps.inspectors.get(param(req, "inspectorId"));
    if (!stored) throw notFound(`Inspector ${param(req, "inspectorId")}`);
    const jobs = (await findEvery(deps.jobs, { inspectorId: stored.id })).map((j) => j.data);
    res.json({ ...stored.data, version: stored.version, workload: workload(stored.id, jobs) });
  });

  router.post("/v1/admin/inspectors", manage, async (req, res) => {
    const body = parse(profileSchema.extend({ id: z.string().regex(/^INS-\d{2,6}$/) }), req.body);
    if (await deps.inspectors.get(body.id)) throw conflict(`Inspector ${body.id} already exists.`);
    const saved = await deps.inspectors.save(body.id, body, 0);
    auditDetail(res, { action: "Inspector added", entityType: "inspector", entityId: body.id, after: body });
    res.status(201).json({ ...saved.data, version: saved.version });
  });

  router.put("/v1/admin/inspectors/:inspectorId", manage, async (req, res) => {
    const id = param(req, "inspectorId");
    const stored = await deps.inspectors.get(id);
    if (!stored) throw notFound(`Inspector ${id}`);
    const ifMatch = Number(/^"?(\d+)"?$/.exec(req.header("if-match") ?? "")?.[1] ?? NaN);
    if (!Number.isInteger(ifMatch)) throw new ProblemError(428, "if-match-required", "If-Match header is required");
    const body = parse(profileSchema, req.body);
    const next: InspectorProfile = { id, ...body };
    const saved = await deps.inspectors.save(id, next, ifMatch);
    auditDetail(res, { action: "Inspector updated", entityType: "inspector", entityId: id, before: stored.data, after: next });
    res.json({ ...saved.data, version: saved.version });
  });

  return router;
}
