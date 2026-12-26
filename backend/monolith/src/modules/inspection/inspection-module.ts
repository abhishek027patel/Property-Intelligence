import { Router } from "express";
import { z } from "zod";
import type { ChecklistItem, InspectionDraft, InspectionJob, ItemResult } from "../../domain/inspection.ts";
import type { OpsJob } from "../../domain/operations.ts";
import { param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import { jobAccess } from "./ownership.ts";
import { qaItemsFromInspection, returnedWork } from "../../domain/inspection-handoff.ts";
import { mayReplaceDraft } from "../../domain/inspection-sync.ts";
import type { InspectorProfile } from "../../domain/inspectors.ts";
import { ProblemError, conflict, notFound } from "../../http/problem.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import { runJobAction } from "../operations/operations-module.ts";
import { apply } from "../operations/workflow.ts";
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
  photoEvidenceIds: z.array(z.string().max(100)).max(20).transform((ids) => [...new Set(ids)]),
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
  /** The checklist version the job was scheduled with (SSOT 23: a report always matches the checklist used). */
  checklistFor: (jobId: string) => Promise<ChecklistItem[]>;
  opsJobs: AggregateStore<OpsJob>;
  inspectors: AggregateStore<InspectorProfile>;
  /** The job's files that arrived and passed their checks, with the checklist item each belongs to. */
  storedPhotos: (jobId: string) => Promise<Map<string, string>>;
}) {
  const router = Router();
  const inspector = requirePermission("inspector_app.use", "jobs.view");

  const { visibleJobIds, assertOwnJob } = jobAccess(deps);

  router.param("jobId", (req, res, next, jobId: string) => {
    assertOwnJob(res.locals.actor as Actor, jobId).then(() => next(), next);
  });

  /**
   * Submitted and still closed. A job in progress with a submitted draft was sent back by QA, so the inspector may work
   * on it again. Read from the job instead of clearing a mark on the draft: there is no second save that could fail.
   */
  const closed = async (jobId: string, draft: ApiDraft | undefined) => Boolean(draft?.submittedAt) && (await deps.opsJobs.get(jobId))?.data.status !== "IN_PROGRESS";

  /** Checking in starts the inspection. The apps may be offline then, so the draft that says so starts it. */
  const startIfScheduled = async (jobId: string, actor: Actor, correlationId: string | null) => {
    if ((await deps.opsJobs.get(jobId))?.data.status === "SCHEDULED") await runJobAction(deps.opsJobs, jobId, { type: "START" }, actor, correlationId);
  };

  router.get("/v1/inspector/jobs", inspector, async (_req, res) => {
    const visible = await visibleJobIds(res.locals.actor as Actor);
    const jobs = visible === "all" ? await deps.jobs.find({}) : (await Promise.all([...visible].map((id) => deps.jobs.get(id)))).filter((j) => j !== null);
    const back = new Map((await findEvery(deps.opsJobs, { status: "IN_PROGRESS" })).flatMap((j) => { const r = returnedWork(j.data); return r ? [[j.id, r] as const] : []; }));
    res.json(jobs.map((j) => ({ ...j.data, returned: back.get(j.id) ?? null })));
  });

  router.get("/v1/inspector/jobs/:jobId/checklist", inspector, async (req, res) => {
    if (!(await deps.jobs.get(param(req, "jobId")))) throw notFound(`Job ${param(req, "jobId")}`);
    res.json(await deps.checklistFor(param(req, "jobId")));
  });

  router.get("/v1/inspector/jobs/:jobId/draft", inspector, async (req, res) => {
    const jobId = param(req, "jobId");
    const [draft, job] = await Promise.all([deps.drafts.get(jobId), deps.opsJobs.get(jobId)]);
    if (!draft) throw notFound(`Draft for ${jobId}`);
    const open = !(await closed(jobId, draft.data));
    res.json({ ...draft.data, submittedAt: open ? null : draft.data.submittedAt, returned: job ? returnedWork(job.data) : null });
  });

  router.put("/v1/inspector/jobs/:jobId/draft", inspector, async (req, res) => {
    const jobId = param(req, "jobId");
    if (!(await deps.jobs.get(jobId))) throw notFound(`Job ${jobId}`);
    const draft = parse(draftSchema, req.body);
    if (draft.jobId !== jobId) throw new ProblemError(400, "job-mismatch", "Draft belongs to another job");
    const current = await deps.drafts.get(jobId);
    if (await closed(jobId, current?.data)) throw conflict("This inspection was already submitted.");
    const basedOn = req.header("if-match")?.replaceAll('"', "") ?? null;
    if (current && !mayReplaceDraft(current.data.updatedAt, draft.updatedAt, basedOn)) {
      throw conflict("The server has other work on this inspection. Download it before saving.");
    }
    const saved = await deps.drafts.save(jobId, { ...draft, submittedAt: null }, current?.version ?? 0);
    if (draft.checkedInAt) await startIfScheduled(jobId, res.locals.actor as Actor, res.locals.correlationId);
    res.json(saved.data);
  });

  router.post("/v1/inspector/jobs/:jobId/submit", inspector, async (req, res) => {
    const jobId = param(req, "jobId");
    const stored = await deps.drafts.get(jobId);
    if (!stored) throw notFound(`Draft for ${jobId}`);
    if (await closed(jobId, stored.data)) throw conflict("This inspection was already submitted.");
    const checklist = await deps.checklistFor(jobId);
    const check = checkSubmission(toRulesDraft(stored.data), checklist);
    if (!check.ready) {
      throw new ProblemError(422, "inspection-incomplete", "Inspection is not complete", `${check.incomplete.length} items need attention.`, [
        ...(check.notCheckedIn ? [{ field: "checkedInAt", code: "required", message: "Check in on arrival" }] : []),
        ...check.incomplete.flatMap(({ item, problems }) => problems.map((p) => ({ field: `results.${item.id}`, code: p, message: problemText[p] }))),
        ...check.roomIssues.flatMap(({ room, problems }) => problems.map((m) => ({ field: `rooms.${room.id}`, code: "invalid", message: m }))),
      ]);
    }
    // Evidence is a stored file, not a number an app sends: each photo must have arrived, for this job and this item.
    const photos = await deps.storedPhotos(jobId);
    const missing = checklist.flatMap((item) => {
      const lost = (stored.data.results[item.id]?.photoEvidenceIds ?? []).filter((e) => photos.get(e) !== item.id).length;
      return lost ? [{ field: `results.${item.id}`, code: "photo-not-stored", message: `${item.label}: ${lost === 1 ? "a photo is" : `${lost} photos are`} not on the server. Remove ${lost === 1 ? "it" : "them"} and take ${lost === 1 ? "it" : "them"} again.` }] : [];
    });
    if (missing.length) throw new ProblemError(422, "photo-not-stored", "Some photos are missing", missing.map((m) => m.message).join(" "), missing);
    const actor = res.locals.actor as Actor;
    const now = new Date().toISOString();
    await startIfScheduled(jobId, actor, res.locals.correlationId);
    const job = await deps.opsJobs.get(jobId);
    if (!job) throw notFound(`Job ${jobId}`);
    const allowed = apply(job.data, { type: "SUBMIT" }, actor.id, now);
    if (!allowed.ok) throw conflict(allowed.reason);
    // The draft first: while the job is still in progress the inspection stays open, so a failed second save can simply
    // be tried again. QA's items (one per issue, or one "confirm coverage" item) are saved together with the job.
    await deps.drafts.save(jobId, { ...stored.data, submittedAt: now }, stored.version);
    res.json(await runJobAction(deps.opsJobs, jobId, { type: "SUBMIT" }, actor, res.locals.correlationId, { qa: qaItemsFromInspection(toRulesDraft(stored.data), checklist) }));
  });

  return router;
}
