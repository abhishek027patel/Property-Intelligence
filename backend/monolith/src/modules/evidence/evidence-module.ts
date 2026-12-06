import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { parse, requirePermission } from "../../http/middleware.ts";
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
    // Fails with 503 until object storage is configured — no fake upload URLs.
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

  return router;
}
