import { Router } from "express";
import { z } from "zod";
import type { OpsJob } from "../../domain/operations.ts";
import { duplicateCandidates, duplicateSearch, mergeProblem, type PropertyRecordView } from "../../domain/property-records.ts";
import { param, parse, requirePermission } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail, auditRead } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import { findEvery, MAX_PAGE, saveTogether, type AggregateStore, type Change, type Stored } from "../../platform/store.ts";
import type { Stores } from "../../app.ts";
import type { PropertyRecord } from "../property/property-module.ts";

/** Customers & properties (SSOT 140.4): search, one property's full record, duplicate detection and merge. */

type Deps = Pick<
  Stores,
  "properties" | "workspaces" | "documents" | "cases" | "inspectionJobs" | "passportEntries" | "passportShares" | "passportCorrections" | "quoteRequests" | "vendorProjects" | "designs" | "decisionInputs" | "audit"
> & { jobs: AggregateStore<OpsJob> };

/** What a merge moves, in the order it moves it: one group per business area, each saved in one go. */
async function recordsOf(deps: Deps, from: string, into: string, intoTitle: string): Promise<{ moves: Change[][]; moved: Record<string, number> }> {
  const of = { propertyId: from };
  const [jobs, cases, documents, inspections, entries, shares, corrections, requests, projects, designs, figures, kept] = await Promise.all([
    findEvery(deps.jobs, of), findEvery(deps.cases, of), findEvery(deps.documents, of), findEvery(deps.inspectionJobs, of),
    findEvery(deps.passportEntries, of), findEvery(deps.passportShares, of), findEvery(deps.passportCorrections, of),
    findEvery(deps.quoteRequests, of), findEvery(deps.vendorProjects, of), findEvery(deps.designs, { link: of }),
    deps.decisionInputs.get(from), deps.decisionInputs.get(into),
  ]);
  const to = <T extends object>(store: AggregateStore<T>, rows: Stored<T>[], patch: Partial<T>) => rows.map((r) => store.change(r.id, { ...r.data, ...patch }, r.version));
  // One set of purchase figures per property: the kept record's own figures stay, otherwise the duplicate's come along.
  const takeFigures = figures?.data.status === "ACTIVE" && (kept === null || kept.data.inputs === null);
  return {
    moves: [
      [...to(deps.jobs, jobs, { propertyId: into, propertyTitle: intoTitle }), ...to(deps.cases, cases, { propertyId: into })],
      to(deps.inspectionJobs, inspections, { propertyId: into, propertyTitle: intoTitle }),
      to(deps.documents, documents, { propertyId: into }),
      [...to(deps.passportEntries, entries, { propertyId: into }), ...to(deps.passportShares, shares, { propertyId: into }), ...to(deps.passportCorrections, corrections, { propertyId: into })],
      [...to(deps.quoteRequests, requests, { propertyId: into }), ...to(deps.vendorProjects, projects, { propertyId: into })],
      designs.map((d) => deps.designs.change(d.id, { ...d.data, link: d.data.link && { ...d.data.link, propertyId: into } }, d.version)),
      takeFigures ? [deps.decisionInputs.change(into, { ...figures.data, propertyId: into }, kept?.version ?? 0), deps.decisionInputs.change(from, { ...figures.data, inputs: null }, figures.version)] : [],
    ],
    moved: {
      jobs: jobs.length, cases: cases.length, documents: documents.length, passportEntries: entries.length, passportLinks: shares.length, passportCorrections: corrections.length,
      quoteRequests: requests.length, projects: projects.length, designs: designs.length, purchaseFigures: takeFigures ? 1 : 0,
    },
  };
}

function view(p: PropertyRecord): PropertyRecordView {
  return { id: p.id, title: p.title, location: p.location, source: p.source, createdBy: p.createdBy, createdAt: p.createdAt, mergedInto: p.mergedInto ?? null };
}

export function propertiesAdminRouter(deps: Deps) {
  const router = Router();
  const canView = requirePermission("customers.view");

  /** The newest 200 that match. The search runs in the database; only the page's own jobs and customers are read. */
  router.get("/v1/admin/properties", canView, async (req, res) => {
    const words = (typeof req.query.q === "string" ? req.query.q.slice(0, 120) : "").split(/\s+/).filter(Boolean).slice(0, 8);
    // Customer names live with the bookings: whose name holds each word?
    const named = await Promise.all(words.map(async (w) => (await deps.jobs.search({ words: [w], fields: ["customerName"], newestBy: "requestedAt", limit: MAX_PAGE })).flatMap((j) => j.data.customerId ?? [])));
    const found = (await deps.properties.search({ words, fields: ["id", "title", "location", "source"], orIn: { field: "createdBy", values: named.map((ids) => [...new Set(ids)]) }, newestBy: "createdAt", limit: 200 })).map((p) => view(p.data));
    const customers = [...new Set(found.map((p) => p.createdBy))];
    const [jobs, customerJobs, theirs] = await Promise.all([deps.jobs.findIn("propertyId", found.map((p) => p.id)), deps.jobs.findIn("customerId", customers), deps.properties.findIn("createdBy", customers)]);
    const jobCount = new Map<string, number>();
    for (const { data: j } of jobs) jobCount.set(j.propertyId, (jobCount.get(j.propertyId) ?? 0) + 1);
    const names = new Map(customerJobs.map(({ data: j }) => [j.customerId, j.customerName]));
    const byCustomer = new Map<string, PropertyRecordView[]>();
    for (const { data } of theirs) byCustomer.set(data.createdBy, [...(byCustomer.get(data.createdBy) ?? []), view(data)]);
    res.json(
      found.map((p) => ({
        ...p,
        customerName: names.get(p.createdBy) ?? null,
        jobs: jobCount.get(p.id) ?? 0,
        // The same customer's, which staff can merge. Likenesses with other customers' records are on the property's page.
        possibleDuplicates: p.mergedInto ? 0 : duplicateCandidates(p, byCustomer.get(p.createdBy) ?? []).length,
      })),
    );
  });

  router.get("/v1/admin/properties/:propertyId", canView, async (req, res) => {
    const id = param(req, "propertyId");
    const stored = await deps.properties.get(id);
    if (!stored) throw notFound(`Property ${id}`);
    // This property's rows only, and the records that share enough words with it to be a duplicate.
    const [alike, jobs, docs, cases, workspace, customerJobs] = await Promise.all([
      deps.properties.search({ ...duplicateSearch(stored.data.source), fields: ["source"], newestBy: "createdAt", limit: MAX_PAGE }),
      deps.jobs.find({ propertyId: id }),
      deps.documents.find({ propertyId: id, stored: true }),
      deps.cases.find({ propertyId: id }),
      deps.workspaces.get(id),
      deps.jobs.find({ customerId: stored.data.createdBy }, { limit: 1 }),
    ]);
    const all = alike.map((p) => view(p.data));
    await auditRead(deps.audit, res, { action: "Customer's property record opened", entityType: "property", entityId: id });
    res.json({
      property: stored.data,
      customerName: customerJobs[0]?.data.customerName ?? null,
      reportPublished: workspace !== null,
      // What the page shows, not whole records with phone numbers and messages: those have their own pages and checks.
      jobs: jobs.map(({ data: { id: jobId, product, status, payment, requestedAt } }) => ({ id: jobId, product, status, payment, requestedAt })),
      documents: docs.map(({ data: { id: docId, type, status, reviewer } }) => ({ id: docId, type, status, reviewer })),
      cases: cases.map(({ data: { id: caseId, subject, kind, status } }) => ({ id: caseId, subject, kind, status })),
      duplicates: duplicateCandidates(view(stored.data), all).slice(0, 20).map((d) => ({ ...d, property: all.find((p) => p.id === d.id) })),
    });
  });

  /** Merge a duplicate into the record to keep: everything recorded for it moves; the duplicate is marked merged. */
  router.post("/v1/admin/properties/:propertyId/merge", requirePermission("properties.merge"), async (req, res) => {
    const fromId = param(req, "propertyId");
    const { into } = parse(z.object({ into: z.string().min(1).max(40) }), req.body);
    const [from, target, fromWorkspace] = await Promise.all([deps.properties.get(fromId), deps.properties.get(into), deps.workspaces.get(fromId)]);
    if (!from || !target) throw notFound("Property");
    const problem = mergeProblem(view(from.data), view(target.data)) ?? (fromWorkspace ? "The duplicate already has a delivered report. Keep that record instead, or merge the other way." : null);
    if (problem) throw new ProblemError(422, "cannot-merge", "Cannot merge these properties", problem);
    // The areas have a database each, so this is not one transaction: the property is marked merged last. If a step before
    // that fails, the same request again moves what is left.
    const { moves, moved } = await recordsOf(deps, fromId, into, target.data.title);
    for (const group of moves) await saveTogether(group);
    await deps.properties.save(fromId, { ...from.data, mergedInto: into }, from.version, [newEvent("PropertyMerged", "property", fromId, { from: fromId, into }, res.locals.correlationId)]);
    auditDetail(res, { action: `Property merged into ${into}`, entityType: "property", entityId: fromId, before: { mergedInto: null }, after: { mergedInto: into, moved } });
    res.json({ merged: fromId, into, jobsMoved: moved.jobs, moved });
  });

  return router;
}
