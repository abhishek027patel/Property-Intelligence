import { Router } from "express";
import { z } from "zod";
import type { ChecklistItem, InspectionDraft, InspectionJob, ItemResult } from "../../domain/inspection.ts";
import type { OpsJob } from "../../domain/operations.ts";
import { actorCan, param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import type { InspectorProfile } from "../../domain/inspectors.ts";
import { ProblemError, conflict, notFound } from "../../http/problem.ts";
import type { AggregateStore } from "../../platform/store.ts";
import { runJobAction } from "../operations/operations-module.ts";
import { checkSubmission, problemText } from "./rules.ts";

/** Inspector API (SSOT 34, 71, Phase 18). The server re-checks the same completeness rules as the app. */

const coverage = z.enum(["NOT_ASSESSED", "NOT_ACCESSIBLE", "LIMITED", "ASSESSED"]);
const severity = z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
const text = (max: number) => z.string().max(max);

const itemResultSchema = z.object({
  coverage: coverage.nullable(),
  coverageReason: text(2000),
  severity: severity.nullable(),
  observation: text(4000),
  photoEvidenceIds: z.array(z.string().max(100)).max(20),
  measurement: text(40),
  noEvidenceReason: text(1000),
});

export const draftSchema = z.object({
  jobId: z.string(),
  checkedInAt: z.string().datetime({ offset: true }).nullable(),
  results: z.record(z.string().max(40), itemResultSchema),
  rooms: z
    .array(z.object({ id: z.string().max(60), room: text(80), lengthM: text(10), widthM: text(10), heightM: text(10) }))
    .max(40),
  submittedAt: z.string().datetime({ offset: true }).nullable(),
  updatedAt: z.string().datetime({ offset: true }),
});

type ApiDraft = z.infer<typeof draftSchema>;

/** API drafts reference uploaded evidence ids; the rules only need to know how many photos exist. */
export function toRulesDraft(draft: ApiDraft): InspectionDraft {
  const results: Record<string, ItemResult> = {};
  for (const [id, r] of Object.entries(draft.results)) {
    results[id] = {
      coverage: r.coverage,
      coverageReason: r.coverageReason,
      severity: r.severity,
      observation: r.observation,
      measurement: r.measurement,
      noEvidenceReason: r.noEvidenceReason,
      photos: r.photoEvidenceIds.map((evidenceId) => ({ id: evidenceId, name: evidenceId, thumbnail: "", capturedAt: "" })),
    };
  }
  return { ...draft, results };
}

export function inspectionRouter(deps: {
  jobs: AggregateStore<InspectionJob>;
  drafts: AggregateStore<ApiDraft>;
  checklist: ChecklistItem[];
  opsJobs: AggregateStore<OpsJob>;
  inspectors: AggregateStore<InspectorProfile>;
}) {
  const router = Router();
  const inspector = requirePermission("inspector_app.use", "jobs.view");

  /**
   * SSOT 140.3: inspectors see their own jobs only. Staff who can view all jobs see everything.
   * An inspector is matched by profile id (dev headers) or by the profile's linked identity-provider user.
   */
  async function visibleJobIds(actor: Actor): Promise<Set<string> | "all"> {
    if (actorCan(actor, "jobs.view")) return "all";
    const profiles = (await deps.inspectors.list()).map((p) => p.data).filter((p) => p.id === actor.id || (p.userId !== null && p.userId === actor.id));
    const ids = new Set(profiles.map((p) => p.id));
    return new Set((await deps.opsJobs.list()).filter((j) => j.data.inspectorId !== null && ids.has(j.data.inspectorId)).map((j) => j.id));
  }

  async function assertOwnJob(actor: Actor, jobId: string) {
    const visible = await visibleJobIds(actor);
    if (visible !== "all" && !visible.has(jobId)) throw notFound(`Job ${jobId}`);
  }

  router.param("jobId", (req, res, next, jobId: string) => {
    assertOwnJob(res.locals.actor as Actor, jobId).then(() => next(), next);
  });

  router.get("/v1/inspector/jobs", inspector, async (_req, res) => {
    const visible = await visibleJobIds(res.locals.actor as Actor);
    res.json((await deps.jobs.list()).filter((j) => visible === "all" || visible.has(j.id)).map((j) => j.data));
  });

  router.get("/v1/inspector/jobs/:jobId/checklist", inspector, async (req, res) => {
    if (!(await deps.jobs.get(param(req, "jobId")))) throw notFound(`Job ${param(req, "jobId")}`);
    res.json(deps.checklist);
  });

  router.get("/v1/inspector/jobs/:jobId/draft", inspector, async (req, res) => {
    const draft = await deps.drafts.get(param(req, "jobId"));
    if (!draft) throw notFound(`Draft for ${param(req, "jobId")}`);
    res.json(draft.data);
  });

  router.put("/v1/inspector/jobs/:jobId/draft", inspector, async (req, res) => {
    const jobId = param(req, "jobId");
    if (!(await deps.jobs.get(jobId))) throw notFound(`Job ${jobId}`);
    const draft = parse(draftSchema, req.body);
    if (draft.jobId !== jobId) throw new ProblemError(400, "job-mismatch", "Draft belongs to another job");
    const current = await deps.drafts.get(jobId);
    if (current?.data.submittedAt) throw conflict("This inspection was already submitted.");
    if (current && Date.parse(current.data.updatedAt) > Date.parse(draft.updatedAt)) {
      throw conflict("The server has a newer version of this draft. Download it before saving.");
    }
    const saved = await deps.drafts.save(jobId, { ...draft, submittedAt: null }, current?.version ?? 0);
    res.json(saved.data);
  });

  router.post("/v1/inspector/jobs/:jobId/submit", inspector, async (req, res) => {
    const jobId = param(req, "jobId");
    const stored = await deps.drafts.get(jobId);
    if (!stored) throw notFound(`Draft for ${jobId}`);
    if (stored.data.submittedAt) throw conflict("This inspection was already submitted.");
    const check = checkSubmission(toRulesDraft(stored.data), deps.checklist);
    if (!check.ready) {
      throw new ProblemError(422, "inspection-incomplete", "Inspection is not complete", `${check.incomplete.length} items need attention.`, [
        ...(check.notCheckedIn ? [{ field: "checkedInAt", code: "required", message: "Check in on arrival" }] : []),
        ...check.incomplete.flatMap(({ item, problems }) => problems.map((p) => ({ field: `results.${item.id}`, code: p, message: problemText[p] }))),
        ...check.roomIssues.flatMap(({ room, problems }) => problems.map((m) => ({ field: `rooms.${room.id}`, code: "invalid", message: m }))),
      ]);
    }
    const job = await runJobAction(deps.opsJobs, jobId, { type: "SUBMIT" }, res.locals.actor as Actor, res.locals.correlationId);
    await deps.drafts.save(jobId, { ...stored.data, submittedAt: new Date().toISOString() }, stored.version);
    res.json(job);
  });

  return router;
}
