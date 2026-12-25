import { randomUUID } from "node:crypto";
import { Router, type Response } from "express";
import { z } from "zod";
import type { OpsJob } from "../../domain/operations.ts";
import type { PropertyWorkspace } from "../../domain/property.ts";
import { reportProblems } from "../../domain/report.ts";
import { correctedReportProblems, CORRECTABLE, correctionChoices, isWaiting, ownCorrectionView, reportCorrectionDecisionProblem, reportCorrectionProblems, type ReportCorrection, type ReportCorrectionInput } from "../../domain/report-corrections.ts";
import { param, parse, requirePermission, requireRole, type Actor } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import { findEvery, saveTogether, type AggregateStore, type Stored } from "../../platform/store.ts";
import type { PropertyRecord } from "../property/property-module.ts";
import type { ReportRecord } from "./reports-module.ts";

/**
 * Correcting an approved report (domain/report-corrections.ts): the customer or staff report a mistake, QA decides, and
 * QA publishes the corrected version. Requests are kept with the report itself. Staff with jobs.view, the platform admin
 * included, see all of them; only reports.approve decides.
 */

const inputSchema = z.object({ about: z.string().max(80), wrong: z.string().max(2000), suggestion: z.string().max(2000) });
const decisionSchema = z.object({ decision: z.enum(["ACCEPTED", "REJECTED"]), note: z.string().max(1000).default("") });

/** Which job's report the customer's workspace shows. A property inspected twice shows the later one. */
export const workspaceJobId = (w: PropertyWorkspace): string | null => w.records.passport.map((e) => /^PE-(.+)-R$/.exec(e.id)?.[1]).filter((id) => id !== undefined).at(-1) ?? null;

/** Fields the lists look for: kept in step with the requests themselves. */
export const withCorrectionList = (r: ReportRecord, corrections: ReportCorrection[]): ReportRecord => ({
  ...r, corrections, correctionWaiting: corrections.some(isWaiting), lastCorrectionAt: corrections.at(-1)?.at ?? null,
});

const invalid = (problems: string[]) => new ProblemError(422, "invalid-correction", "The request is not complete", problems.join(" "), problems.map((message) => ({ field: "correction", code: "invalid", message })));

export function reportCorrectionsRouter(deps: {
  reports: AggregateStore<ReportRecord>;
  jobs: AggregateStore<OpsJob>;
  workspaces: AggregateStore<PropertyWorkspace>;
  properties: AggregateStore<PropertyRecord>;
  /** The customer's workspace for this job, made from the given report. */
  buildWorkspace: (job: OpsJob, record: ReportRecord) => Promise<PropertyWorkspace>;
}) {
  const router = Router();
  const see = requirePermission("jobs.view");
  const decide = requirePermission("reports.approve");

  async function reportOf(jobId: string) {
    const [report, job] = await Promise.all([deps.reports.get(jobId), deps.jobs.get(jobId)]);
    if (!report || !job) throw notFound(`Report for ${jobId}`);
    return { report, job };
  }

  async function add(res: Response, jobId: string, input: ReportCorrectionInput, from: ReportCorrection["from"]): Promise<ReportCorrection> {
    const { report, job } = await reportOf(jobId);
    if (!CORRECTABLE.includes(job.data.status)) throw conflict("This report is not approved yet: QA can still edit it.");
    if (job.data.status === "DELIVERED") await shownToCustomer(job.data);
    const earlier = report.data.corrections ?? [];
    const problems = reportCorrectionProblems(input, report.data.current.findings, earlier.filter(isWaiting).length);
    if (problems.length) throw invalid(problems);
    const actor = res.locals.actor as Actor;
    const c: ReportCorrection = {
      id: `RC-${randomUUID().slice(0, 8).toUpperCase()}`, jobId, propertyTitle: job.data.propertyTitle, at: new Date().toISOString(), from, byId: actor.id, byName: actor.name,
      about: input.about, aboutLabel: correctionChoices(report.data.current.findings).find((x) => x.value === input.about)?.label ?? input.about,
      wrong: input.wrong.trim(), suggestion: input.suggestion.trim(), status: "OPEN", decidedAt: null, decidedBy: null, note: null, publishedAt: null,
    };
    await deps.reports.save(jobId, withCorrectionList(report.data, [...earlier, c]), report.version, [newEvent("ReportCorrectionRequested", "reports", jobId, { jobId, correctionId: c.id, from }, res.locals.correlationId)]);
    auditDetail(res, { action: "Mistake in a report reported", entityType: "report", entityId: jobId, after: { correctionId: c.id, about: c.about, from } });
    return c;
  }

  /** A later inspection's report has taken this one's place: correcting the old one would hide the new one. */
  async function shownToCustomer(job: OpsJob): Promise<Stored<PropertyWorkspace>> {
    const workspace = await deps.workspaces.get(job.propertyId);
    if (!workspace || workspace.data.isSample || workspaceJobId(workspace.data) !== job.id) throw conflict("The customer no longer sees this report: a newer one has replaced it.");
    return workspace;
  }

  /* ---------- Staff ---------- */

  router.get("/v1/admin/report-corrections", see, async (req, res) => {
    const rows = req.query.state === "waiting"
      ? await findEvery(deps.reports, { correctionWaiting: true })
      : await deps.reports.search({ words: [], fields: [], newestBy: "lastCorrectionAt", limit: 100 });
    const all = rows.flatMap((r) => r.data.corrections ?? []).sort((a, b) => b.at.localeCompare(a.at));
    res.json(req.query.state === "waiting" ? all.filter(isWaiting) : all);
  });

  router.post("/v1/admin/reports/:jobId/corrections", see, async (req, res) => {
    res.status(201).json(await add(res, param(req, "jobId"), parse(inputSchema, req.body), "STAFF"));
  });

  router.post("/v1/admin/reports/:jobId/corrections/:correctionId/decision", decide, async (req, res) => {
    const jobId = param(req, "jobId"), id = param(req, "correctionId");
    const { decision, note } = parse(decisionSchema, req.body);
    const { report } = await reportOf(jobId);
    const found = report.data.corrections?.find((c) => c.id === id);
    if (!found) throw notFound(`Correction ${id}`);
    const problem = reportCorrectionDecisionProblem(found, decision, note);
    if (problem) throw isWaiting(found) && decision === "REJECTED" ? invalid([problem]) : conflict(problem);
    const actor = res.locals.actor as Actor;
    const at = new Date().toISOString();
    const decided: ReportCorrection = { ...found, status: decision, decidedAt: at, decidedBy: actor.name, note: note.trim() || null };
    const corrections = (report.data.corrections ?? []).map((c) => (c.id === id ? decided : c));
    const accepted = corrections.some((c) => c.status === "ACCEPTED");
    // One copy to correct, however many requests are accepted; it goes when none is left. The approved report is untouched.
    const { revision, ...rest } = report.data;
    const next: ReportRecord = { ...rest, ...(accepted ? { revision: revision ?? { draft: rest.current, openedAt: at, openedBy: actor.name } } : {}) };
    // The customer hears about a rejection of what they reported; an accepted one ends with the corrected report.
    const tell = decision === "REJECTED" && found.from === "CUSTOMER";
    await deps.reports.save(jobId, withCorrectionList(next, corrections), report.version, [newEvent(tell ? "ReportCorrectionDeclined" : "ReportCorrectionDecided", "reports", jobId, { jobId, correctionId: id, decision }, res.locals.correlationId)]);
    auditDetail(res, { action: `Report correction ${decision.toLowerCase()}`, entityType: "report", entityId: jobId, before: { correctionId: id, status: found.status }, after: { status: decision, note: decided.note } });
    res.json(decided);
  });

  /** QA approves the corrected copy: it becomes the report, the customer sees it with a note, the old version is kept. */
  router.post("/v1/admin/reports/:jobId/corrected", decide, async (req, res) => {
    const jobId = param(req, "jobId");
    const { note } = parse(z.object({ note: z.string().max(1000) }), req.body);
    const { report, job } = await reportOf(jobId);
    const { revision, ...rest } = report.data;
    if (!revision) throw conflict("No correction is being made to this report.");
    const problems = [...correctedReportProblems(rest.current, revision.draft, note), ...reportProblems(revision.draft)];
    if (problems.length) throw invalid(problems);
    const actor = res.locals.actor as Actor;
    const at = new Date().toISOString();
    const version = revision.draft.version;
    const record = withCorrectionList(
      { ...rest, current: revision.draft, corrected: [...(rest.corrected ?? []), { at, version, text: note.trim(), by: actor.name, replaced: rest.current.version }] },
      (rest.corrections ?? []).map((c) => (c.status === "ACCEPTED" ? { ...c, status: "PUBLISHED" as const, publishedAt: at } : c)),
    );
    // Not delivered yet: the customer has seen nothing, and gets the corrected report as the first one.
    const delivered = job.data.status === "DELIVERED";
    const workspace = delivered ? await shownToCustomer(job.data) : null;
    await saveTogether([
      deps.reports.change(jobId, record, report.version, [newEvent(delivered ? "ReportCorrected" : "ReportCorrectionDecided", "reports", jobId, { jobId, version }, res.locals.correlationId)]),
      ...(workspace ? [deps.workspaces.change(workspace.id, await deps.buildWorkspace(job.data, record), workspace.version)] : []),
    ]);
    auditDetail(res, { action: `Corrected report published as version ${version}`, entityType: "report", entityId: jobId, before: { version: rest.current.version }, after: { version, note: note.trim() } });
    res.json({ version, delivered });
  });

  /* ---------- Customer ---------- */

  async function ownReport(actor: Actor, propertyId: string): Promise<string> {
    const [property, workspace] = await Promise.all([deps.properties.get(propertyId), deps.workspaces.get(propertyId)]);
    if (!property || property.data.createdBy !== actor.id) throw notFound(`Property ${propertyId}`);
    const jobId = workspace && !workspace.data.isSample ? workspaceJobId(workspace.data) : null;
    if (!jobId) throw new ProblemError(409, "no-report-yet", "No report yet", "A mistake can be reported once the report is delivered.");
    return jobId;
  }

  router.get("/v1/properties/:propertyId/report/corrections", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const { report } = await reportOf(await ownReport(actor, param(req, "propertyId")));
    res.json((report.data.corrections ?? []).filter((c) => c.from === "CUSTOMER" && c.byId === actor.id).map(ownCorrectionView).reverse());
  });

  router.post("/v1/properties/:propertyId/report/corrections", requireRole("customer"), async (req, res) => {
    const jobId = await ownReport(res.locals.actor as Actor, param(req, "propertyId"));
    res.status(201).json(ownCorrectionView(await add(res, jobId, parse(inputSchema, req.body), "CUSTOMER")));
  });

  return router;
}
