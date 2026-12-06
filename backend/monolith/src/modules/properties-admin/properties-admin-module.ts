import { Router } from "express";
import { z } from "zod";
import type { StoredDocument } from "../../domain/documents.ts";
import type { OpsJob } from "../../domain/operations.ts";
import type { PropertyWorkspace } from "../../domain/property.ts";
import { duplicateCandidates, mergeProblem, searchProperties, type PropertyRecordView } from "../../domain/property-records.ts";
import type { SupportCase } from "../../domain/support.ts";
import { param, parse, requirePermission } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";
import type { PropertyRecord } from "../property/property-module.ts";

/** Customers & properties (SSOT 140.4): search, one property's full record, duplicate detection and merge. */

type Deps = {
  properties: AggregateStore<PropertyRecord>;
  workspaces: AggregateStore<PropertyWorkspace>;
  jobs: AggregateStore<OpsJob>;
  documents: AggregateStore<StoredDocument>;
  cases: AggregateStore<SupportCase>;
};

function view(p: PropertyRecord): PropertyRecordView {
  return { id: p.id, title: p.title, location: p.location, source: p.source, createdBy: p.createdBy, createdAt: p.createdAt, mergedInto: p.mergedInto ?? null };
}

export function propertiesAdminRouter(deps: Deps) {
  const router = Router();
  const canView = requirePermission("customers.view");

  async function customerNames(): Promise<Record<string, string>> {
    const names: Record<string, string> = {};
    for (const j of await deps.jobs.list()) if (j.data.customerId) names[j.data.customerId] = j.data.customerName;
    return names;
  }

  router.get("/v1/admin/properties", canView, async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.slice(0, 120) : "";
    const [properties, jobs, names] = await Promise.all([deps.properties.list(), deps.jobs.list(), customerNames()]);
    const all = properties.map((p) => view(p.data));
    res.json(
      searchProperties(all, q, names)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 200)
        .map((p) => ({
          ...p,
          customerName: names[p.createdBy] ?? null,
          jobs: jobs.filter((j) => j.data.propertyId === p.id).length,
          possibleDuplicates: p.mergedInto ? 0 : duplicateCandidates(p, all).length,
        })),
    );
  });

  router.get("/v1/admin/properties/:propertyId", canView, async (req, res) => {
    const id = param(req, "propertyId");
    const stored = await deps.properties.get(id);
    if (!stored) throw notFound(`Property ${id}`);
    const [properties, jobs, docs, cases, workspace, names] = await Promise.all([deps.properties.list(), deps.jobs.list(), deps.documents.list(), deps.cases.list(), deps.workspaces.get(id), customerNames()]);
    const all = properties.map((p) => view(p.data));
    res.json({
      property: stored.data,
      customerName: names[stored.data.createdBy] ?? null,
      reportPublished: workspace !== null,
      jobs: jobs.map((j) => j.data).filter((j) => j.propertyId === id),
      documents: docs.map((d) => d.data).filter((d) => d.propertyId === id && d.stored),
      cases: cases.map((c) => c.data).filter((c) => c.propertyId === id),
      duplicates: duplicateCandidates(view(stored.data), all).map((d) => ({ ...d, property: all.find((p) => p.id === d.id) })),
    });
  });

  /** Merge a duplicate into the record to keep: jobs, documents and cases move; the duplicate is marked merged. */
  router.post("/v1/admin/properties/:propertyId/merge", requirePermission("properties.merge"), async (req, res) => {
    const fromId = param(req, "propertyId");
    const { into } = parse(z.object({ into: z.string().min(1).max(40) }), req.body);
    const [from, target, fromWorkspace] = await Promise.all([deps.properties.get(fromId), deps.properties.get(into), deps.workspaces.get(fromId)]);
    if (!from || !target) throw notFound("Property");
    const problem = mergeProblem(view(from.data), view(target.data)) ?? (fromWorkspace ? "The duplicate already has a delivered report. Keep that record instead, or merge the other way." : null);
    if (problem) throw new ProblemError(422, "cannot-merge", "Cannot merge these properties", problem);
    let moved = 0;
    for (const j of await deps.jobs.list()) {
      if (j.data.propertyId !== fromId) continue;
      await deps.jobs.save(j.id, { ...j.data, propertyId: into, propertyTitle: target.data.title }, j.version);
      moved += 1;
    }
    for (const d of await deps.documents.list()) if (d.data.propertyId === fromId) await deps.documents.save(d.id, { ...d.data, propertyId: into }, d.version);
    for (const c of await deps.cases.list()) if (c.data.propertyId === fromId) await deps.cases.save(c.id, { ...c.data, propertyId: into }, c.version);
    await deps.properties.save(fromId, { ...from.data, mergedInto: into }, from.version, [newEvent("PropertyMerged", "property", fromId, { from: fromId, into }, res.locals.correlationId)]);
    auditDetail(res, { action: `Property merged into ${into}`, entityType: "property", entityId: fromId, before: { mergedInto: null }, after: { mergedInto: into, jobsMoved: moved } });
    res.json({ merged: fromId, into, jobsMoved: moved });
  });

  return router;
}
