import { pageParams, setNextCursor } from "../../http/paging.ts";
import { Router } from "express";
import { CORRECTION_PROBLEM, type InspectionCorrection } from "../../domain/inspection-handoff.ts";
import { z } from "zod";
import type { OpsJob } from "../../domain/operations.ts";
import { emptyDraft, reportProblems, SYSTEMS, type DraftFinding, type ReportDraft } from "../../domain/report.ts";
import type { Severity } from "../../domain/trust.ts";
import { param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";

/**
 * Report authoring (SSOT 140.4, 140.8): QA turns a submitted inspection into the customer report.
 * Each save is a new version (kept). Approval itself is a job action, gated on reportProblems().
 * PDF: the workforce app prints the report (browser "Save as PDF"); server-side PDF is not built yet.
 */

export type ReportVersion = { version: number; savedAt: string; savedBy: string; snapshot: ReportDraft };
export type ReportRecord = { current: ReportDraft; versions: ReportVersion[] };

const MAX_VERSIONS = 100;
export const EDITABLE: OpsJob["status"][] = ["SUBMITTED", "QA_REVIEW"];

const text = (max: number) => z.string().max(max);
const coverage = z.enum(["NOT_ASSESSED", "NOT_ACCESSIBLE", "LIMITED", "ASSESSED"]);
const severity = z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
const system = z.enum(["Structure", "Electrical", "Plumbing", "Interior", "Exterior", "Documents"]);
const money = z.number().int().min(0).max(1_000_000_000).nullable();

const findingSchema: z.ZodType<DraftFinding> = z.object({
  id: z.string().min(1).max(40),
  title: text(200),
  system,
  location: text(200),
  summary: text(4000),
  severity,
  confidenceBand: z.enum(["LOW", "MEDIUM", "HIGH"]),
  confidenceBasis: text(1000),
  verification: z.enum(["AI_DETECTED", "EVIDENCE_RECORDED", "INSPECTOR_OBSERVED", "PROFESSIONALLY_VERIFIED"]),
  needsQuote: z.boolean(),
  estimateMin: money,
  estimateMax: money,
  estimateBasis: text(1200).optional(),
  recommendation: text(2000),
  professionalReview: z.enum(["NOT_REQUIRED", "REQUIRED", "COMPLETED"]),
});

/** What a client may change. Identity, version and timestamps are set by the server. */
const editSchema = z.object({
  inspectedOn: z.string().date().nullable(),
  decisionSignal: text(140),
  summary: text(4000),
  nextSteps: text(2000),
  basis: text(4000),
  systems: z.array(z.object({ system, coverage: coverage.nullable(), note: text(1000) })).length(SYSTEMS.length),
  findings: z.array(findingSchema).max(200),
});

function summary(id: string, r: ReportRecord) {
  return { jobId: id, version: r.current.version, updatedAt: r.current.updatedAt, updatedBy: r.current.updatedBy, openChecks: reportProblems(r.current).length };
}

export function reportsRouter(deps: {
  reports: AggregateStore<ReportRecord>;
  jobs: AggregateStore<OpsJob>;
  /** Findings pre-filled from the submitted inspection, or null if the job has no inspector draft (sample jobs). */
  inspectionFindings?: (jobId: string) => Promise<DraftFinding[] | null>;
  /** How the latest inspection differs from an older report draft, or null when the report is up to date. */
  correction?: (report: ReportDraft) => Promise<InspectionCorrection | null>;
}) {
  const router = Router();
  const view = requirePermission("jobs.view", "reports.edit");
  const edit = requirePermission("reports.edit");

  router.get("/v1/admin/reports", view, async (req, res) => {
    const page = pageParams(req);
    const rows = await deps.reports.find({}, page);
    setNextCursor(res, rows, page);
    res.json(rows.map((r) => summary(r.id, r.data)));
  });

  router.get("/v1/admin/reports/:jobId", view, async (req, res) => {
    const stored = await deps.reports.get(param(req, "jobId"));
    if (!stored) throw notFound(`Report for ${param(req, "jobId")}`);
    res.setHeader("etag", `"${stored.version}"`);
    res.json({
      report: stored.data.current,
      problems: reportProblems(stored.data.current),
      correction: (await deps.correction?.(stored.data.current)) ?? null,
      versions: stored.data.versions.map(({ version, savedAt, savedBy }) => ({ version, savedAt, savedBy })),
    });
  });

  router.get("/v1/admin/reports/:jobId/versions/:version", view, async (req, res) => {
    const stored = await deps.reports.get(param(req, "jobId"));
    const v = Number(param(req, "version"));
    const found = stored?.data.versions.find((x) => x.version === v);
    if (!found) throw notFound(`Version ${v}`);
    res.json(found);
  });

  /** Start a draft from a submitted inspection: one finding per QA item, so nothing recorded is lost. */
  router.post("/v1/admin/reports/:jobId", edit, async (req, res) => {
    const jobId = param(req, "jobId");
    const job = await deps.jobs.get(jobId);
    if (!job) throw notFound(`Job ${jobId}`);
    if (!EDITABLE.includes(job.data.status)) throw conflict("A report can be started once the inspection is submitted.");
    if (await deps.reports.get(jobId)) throw conflict("A report draft already exists for this job.");
    const actor = res.locals.actor as Actor;
    const draft = emptyDraft(jobId, job.data.propertyId, job.data.propertyTitle, job.data.city, actor.name);
    draft.inspectedOn = job.data.scheduledAt ? job.data.scheduledAt.slice(0, 10) : null;
    const fromInspection = deps.inspectionFindings ? await deps.inspectionFindings(jobId) : null;
    draft.findings = fromInspection ?? job.data.qa.filter((q) => q.findingId !== "COVERAGE").map((q) => ({
      id: q.findingId, title: q.title, system: "Structure", location: "", summary: "",
      severity: (["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(q.severity) ? q.severity : "MEDIUM") as Severity,
      confidenceBand: "MEDIUM", confidenceBasis: "", verification: "INSPECTOR_OBSERVED", needsQuote: false,
      estimateMin: null, estimateMax: null, recommendation: "", professionalReview: "NOT_REQUIRED",
    }));
    const record: ReportRecord = { current: draft, versions: [{ version: 1, savedAt: draft.updatedAt, savedBy: actor.name, snapshot: draft }] };
    const saved = await deps.reports.save(jobId, record, 0, [newEvent("ReportDraftCreated", "reports", jobId, { jobId }, res.locals.correlationId)]);
    auditDetail(res, { action: "Report draft started", entityType: "report", entityId: jobId, after: { version: 1 } });
    res.status(201).setHeader("etag", `"${saved.version}"`);
    res.json({ report: saved.data.current, problems: reportProblems(saved.data.current), versions: [{ version: 1, savedAt: draft.updatedAt, savedBy: actor.name }] });
  });

  /** Save a new version. Needs If-Match with the version the editor loaded (no silent overwrites). */
  router.put("/v1/admin/reports/:jobId", edit, async (req, res) => {
    const jobId = param(req, "jobId");
    const ifMatch = /^"?(\d+)"?$/.exec(req.header("if-match") ?? "")?.[1];
    if (!ifMatch) throw new ProblemError(428, "if-match-required", "If-Match header is required", "Send the ETag of the report you edited.");
    const [stored, job] = await Promise.all([deps.reports.get(jobId), deps.jobs.get(jobId)]);
    if (!stored || !job) throw notFound(`Report for ${jobId}`);
    if (!EDITABLE.includes(job.data.status)) throw conflict("This report is approved or the job is closed; it can no longer be edited.");
    if (Number(ifMatch) !== stored.version) throw new ProblemError(412, "stale", "Someone else saved this report", "Reload to see their changes before saving.");
    const body = parse(editSchema, req.body);
    const actor = res.locals.actor as Actor;
    const now = new Date().toISOString();
    const next: ReportDraft = { ...stored.data.current, ...body, version: stored.data.current.version + 1, updatedAt: now, updatedBy: actor.name };
    const versions = [...stored.data.versions, { version: next.version, savedAt: now, savedBy: actor.name, snapshot: next }].slice(-MAX_VERSIONS);
    const saved = await deps.reports.save(jobId, { current: next, versions }, stored.version, [
      newEvent("ReportDraftSaved", "reports", jobId, { jobId, version: next.version }, res.locals.correlationId),
    ]);
    const problems = reportProblems(next);
    auditDetail(res, {
      action: `Report saved as version ${next.version}`,
      entityType: "report",
      entityId: jobId,
      before: { version: stored.data.current.version, openChecks: reportProblems(stored.data.current).length },
      after: { version: next.version, openChecks: problems.length },
    });
    res.setHeader("etag", `"${saved.version}"`);
    res.json({ report: next, problems, versions: versions.map(({ version, savedAt, savedBy }) => ({ version, savedAt, savedBy })) });
  });

  return router;
}

export async function reportReadiness(reports: AggregateStore<ReportRecord>, jobId: string, correction: (report: ReportDraft) => Promise<InspectionCorrection | null>): Promise<string[]> {
  const stored = await reports.get(jobId);
  if (!stored) return ["No report draft yet."];
  return [...((await correction(stored.data.current)) ? [CORRECTION_PROBLEM] : []), ...reportProblems(stored.data.current)];
}
