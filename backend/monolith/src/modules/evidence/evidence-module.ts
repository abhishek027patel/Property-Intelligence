import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { actorCan, param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import type { InspectorProfile } from "../../domain/inspectors.ts";
import type { OpsJob } from "../../domain/operations.ts";
import { jobAccess } from "../inspection/ownership.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import type { AggregateStore } from "../../platform/store.ts";
import type { AiPhotoNote } from "../../domain/ai-photo-check.ts";

/** Evidence context (SSOT A.10, 72): metadata here, binaries go straight to object storage. */

export type EvidenceRecord = {
  id: string;
  jobId: string;
  checklistItemId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  objectKey: string;
  status: "UPLOAD_PENDING" | "STORED";
  storedAt?: string;
  verification: "EVIDENCE_RECORDED";
  createdBy: string;
  createdAt: string;
  /** Staff-only AI note (photo check). Never changes verification. */
  aiNote?: AiPhotoNote;
};

export const uploadSchema = z.object({
  jobId: z.string().min(1).max(40),
  checklistItemId: z.string().min(1).max(40),
  fileName: z.string().min(1).max(200),
  contentType: z.enum(["image/jpeg", "image/png", "image/heic", "video/mp4", "application/pdf"]),
  sizeBytes: z.number().int().min(1).max(25 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export function evidenceRouter(deps: {
  evidence: AggregateStore<EvidenceRecord>;
  storage: ObjectStorage;
  inspectors: AggregateStore<InspectorProfile>;
  opsJobs: AggregateStore<OpsJob>;
}) {
  const router = Router();
  const { assertOwnJob } = jobAccess(deps);

  /** Evidence record, only if the caller may see its job. */
  async function ownEvidence(actor: Actor, id: string) {
    const stored = await deps.evidence.get(id);
    if (!stored) throw notFound(`Evidence ${id}`);
    await assertOwnJob(actor, stored.data.jobId);
    return stored;
  }

  router.post("/v1/evidence/uploads", requirePermission("inspector_app.use", "jobs.view"), async (req, res) => {
    const body = parse(uploadSchema, req.body);
    if (!(await deps.opsJobs.get(body.jobId))) throw notFound(`Job ${body.jobId}`);
    await assertOwnJob(res.locals.actor as Actor, body.jobId);
    const id = `EV-${randomUUID()}`;
    const objectKey = `jobs/${body.jobId}/evidence/${id}`;
    // Local disk for now (signed upload link); 503 if storage is switched off — never a fake URL.
    const slot = await deps.storage.createUploadSlot(objectKey, body.contentType, body.sizeBytes);
    const record: EvidenceRecord = {
      ...body,
      id,
      objectKey,
      status: "UPLOAD_PENDING",
      verification: "EVIDENCE_RECORDED",
      createdBy: res.locals.actor.id,
      createdAt: new Date().toISOString(),
    };
    await deps.evidence.save(id, record, 0, [newEvent("EvidenceUploadRequested", "evidence", id, { jobId: body.jobId, contentType: body.contentType }, res.locals.correlationId)]);
    res.status(201).json({ evidenceId: id, uploadUrl: slot.uploadUrl, expiresAt: slot.expiresAt });
  });

  /** After the client uploaded to the signed URL: check the file is there with the declared size and SHA-256. */
  router.post("/v1/evidence/:evidenceId/complete", requirePermission("inspector_app.use", "jobs.view"), async (req, res) => {
    const id = param(req, "evidenceId");
    const stored = await ownEvidence(res.locals.actor as Actor, id);
    if (stored.data.status === "STORED") {
      res.json(stored.data);
      return;
    }
    const object = await deps.storage.stat(stored.data.objectKey);
    if (!object) throw conflict("The file has not been uploaded yet.");
    if (object.sizeBytes !== stored.data.sizeBytes || object.sha256 !== stored.data.sha256) {
      throw new ProblemError(422, "integrity-check-failed", "Uploaded file does not match", "Size or SHA-256 differs from what was declared. Upload it again.");
    }
    const next: EvidenceRecord = { ...stored.data, status: "STORED", storedAt: new Date().toISOString() };
    const saved = await deps.evidence.save(id, next, stored.version, [
      newEvent("EvidenceStored", "evidence", id, { jobId: next.jobId, sha256: next.sha256 }, res.locals.correlationId),
    ]);
    auditDetail(res, { action: "Evidence stored", entityType: "evidence", entityId: id, before: { status: stored.data.status }, after: { status: "STORED", sha256: next.sha256, jobId: next.jobId } });
    res.json(saved.data);
  });

  router.get("/v1/evidence/:evidenceId", requirePermission("inspector_app.use", "jobs.view"), async (req, res) => {
    const stored = await ownEvidence(res.locals.actor as Actor, param(req, "evidenceId"));
    res.json(stored.data);
  });

  /** Evidence for one job, for QA ("findings beside their evidence", SSOT 140.4). */
  router.get("/v1/admin/jobs/:jobId/evidence", requirePermission("jobs.view"), async (req, res) => {
    const jobId = param(req, "jobId");
    res.json((await deps.evidence.list()).map((e) => e.data).filter((e) => e.jobId === jobId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  });

  /**
   * The file itself. Staff and the job's inspector; and the customer who booked the job once the report is
   * delivered (the evidence behind their report). Streams from storage; never cached by shared caches.
   */
  router.get("/v1/evidence/:evidenceId/content", async (req, res) => {
    const actor = res.locals.actor as Actor;
    const id = param(req, "evidenceId");
    const record = await deps.evidence.get(id);
    if (!record) throw notFound(`Evidence ${id}`);
    const job = await deps.opsJobs.get(record.data.jobId);
    const customerMayView = actor.roles.includes("customer") && job?.data.customerId === actor.id && job.data.status === "DELIVERED";
    const stored = customerMayView ? record : await ownEvidence(actor, id);
    if (!customerMayView && !actorCan(actor, "jobs.view") && !actorCan(actor, "inspector_app.use")) throw notFound(`Evidence ${id}`);
    if (stored.data.status !== "STORED") throw notFound(`Evidence ${id}`);
    const stream = await deps.storage.read(stored.data.objectKey);
    if (!stream) throw notFound("Evidence file");
    res.setHeader("content-type", stored.data.contentType);
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-disposition", `inline; filename="${stored.data.id}"`);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  });

  return router;
}
