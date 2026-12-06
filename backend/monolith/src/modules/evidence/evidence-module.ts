import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { param, parse, requirePermission } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import type { AggregateStore } from "../../platform/store.ts";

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
};

export const uploadSchema = z.object({
  jobId: z.string().min(1).max(40),
  checklistItemId: z.string().min(1).max(40),
  fileName: z.string().min(1).max(200),
  contentType: z.enum(["image/jpeg", "image/png", "image/heic", "video/mp4", "application/pdf"]),
  sizeBytes: z.number().int().min(1).max(25 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export function evidenceRouter(deps: { evidence: AggregateStore<EvidenceRecord>; storage: ObjectStorage }) {
  const router = Router();

  router.post("/v1/evidence/uploads", requirePermission("inspector_app.use", "jobs.view"), async (req, res) => {
    const body = parse(uploadSchema, req.body);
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
    const stored = await deps.evidence.get(id);
    if (!stored) throw notFound(`Evidence ${id}`);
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
    const stored = await deps.evidence.get(param(req, "evidenceId"));
    if (!stored) throw notFound(`Evidence ${param(req, "evidenceId")}`);
    res.json(stored.data);
  });

  /** The file itself, for signed-in staff. Streams from storage; never cached by shared caches. */
  router.get("/v1/evidence/:evidenceId/content", requirePermission("jobs.view", "inspector_app.use"), async (req, res) => {
    const stored = await deps.evidence.get(param(req, "evidenceId"));
    if (!stored || stored.data.status !== "STORED") throw notFound(`Evidence ${param(req, "evidenceId")}`);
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
