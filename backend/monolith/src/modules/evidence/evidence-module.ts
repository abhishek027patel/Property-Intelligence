import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { actorCan, param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import type { InspectorProfile } from "../../domain/inspectors.ts";
import type { OpsJob } from "../../domain/operations.ts";
import { jobAccess } from "../inspection/ownership.ts";
import type { MalwareScanner } from "../../platform/malware.ts";
import { acceptUpload, checkStored } from "../../platform/upload-check.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail, auditRead, type AuditLog } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import type { AggregateStore } from "../../platform/store.ts";
import type { MediaKind } from "../../domain/image-file.ts";
import type { AiPhotoNote } from "../../domain/ai-photo-check.ts";
import { missingParts, partCount, partSize, RESUMABLE_MAX_BYTES, THUMBNAIL_MAX_BYTES, UPLOAD_PART_BYTES } from "../../domain/mobile.ts";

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
  /** REFUSED: a virus, or not a photo, video or PDF. The file is deleted; the record says why, so nobody sends it again. */
  status: "UPLOAD_PENDING" | "STORED" | "REFUSED";
  refusal?: string;
  storedAt?: string;
  verification: "EVIDENCE_RECORDED";
  createdBy: string;
  createdAt: string;
  /** Staff-only AI note (photo check). Never changes verification. */
  aiNote?: AiPhotoNote;
  /** Set when the file goes up in parts (resumable upload, SSOT 141.5). */
  uploadId?: string;
  /** The parts are joined; what is left is the check, which can be tried again without sending the file again. */
  joined?: boolean;
  /** Never finished, so what had arrived was deleted (upload-cleanup.ts). The phone starts the file again. */
  clearedAt?: string;
  /** A small JPEG made on the capturing phone, checked and stored next to the file (SSOT 141.5). */
  thumbnail?: { objectKey: string; sizeBytes: number; sha256: string; status: "UPLOAD_PENDING" | "STORED" };
};

export const uploadSchema = z.object({
  jobId: z.string().min(1).max(40),
  checklistItemId: z.string().min(1).max(40),
  fileName: z.string().min(1).max(200),
  contentType: z.enum(["image/jpeg", "image/png", "image/heic", "video/mp4", "video/quicktime", "application/pdf"]),
  sizeBytes: z.number().int().min(1).max(RESUMABLE_MAX_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  /** Upload in 5 MiB parts that can be resumed (the mobile app). Required above 25 MB. */
  resumable: z.boolean().optional(),
});

const SINGLE_MAX_BYTES = 25 * 1024 * 1024;
const thumbnailSchema = z.object({ sizeBytes: z.number().int().min(100).max(THUMBNAIL_MAX_BYTES), sha256: z.string().regex(/^[a-f0-9]{64}$/) });

const refused = (e: EvidenceRecord) => new ProblemError(422, "file-refused", "This file cannot be accepted", e.refusal ?? "It was refused by our checks.");

export function evidenceRouter(deps: {
  audit: AuditLog;
  evidence: AggregateStore<EvidenceRecord>;
  storage: ObjectStorage;
  scanner: MalwareScanner;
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
    const { resumable, ...body } = parse(uploadSchema, req.body);
    if (!resumable && body.sizeBytes > SINGLE_MAX_BYTES) {
      throw new ProblemError(422, "too-large", "File is too large for a single upload", "Files over 25 MB must use a resumable upload.");
    }
    if (!(await deps.opsJobs.get(body.jobId))) throw notFound(`Job ${body.jobId}`);
    await assertOwnJob(res.locals.actor as Actor, body.jobId);
    const id = `EV-${randomUUID()}`;
    const objectKey = `jobs/${body.jobId}/evidence/${id}`;
    // Local disk or S3 (signed upload links); 503 if storage is switched off — never a fake URL.
    const slot = resumable ? null : await deps.storage.createUploadSlot(objectKey, body.contentType, body.sizeBytes);
    const multipart = resumable ? await deps.storage.startMultipart(objectKey, body.contentType) : null;
    const record: EvidenceRecord = {
      ...body,
      id,
      objectKey,
      status: "UPLOAD_PENDING",
      verification: "EVIDENCE_RECORDED",
      createdBy: res.locals.actor.id,
      createdAt: new Date().toISOString(),
      ...(multipart ? { uploadId: multipart.uploadId } : {}),
    };
    await deps.evidence.save(id, record, 0, [newEvent("EvidenceUploadRequested", "evidence", id, { jobId: body.jobId, contentType: body.contentType }, res.locals.correlationId)]);
    res.status(201).json({
      evidenceId: id,
      uploadUrl: slot?.uploadUrl ?? null,
      expiresAt: slot?.expiresAt ?? null,
      parts: multipart ? { partSize: UPLOAD_PART_BYTES, partCount: partCount(body.sizeBytes) } : null,
    });
  });

  /**
   * After the client uploaded: the file must be there with the declared size and SHA-256, really be a photo, video or
   * PDF, and pass the virus check. Evidence is kept exactly as it was taken: the place and time in a photo are part of it.
   */
  router.post("/v1/evidence/:evidenceId/complete", requirePermission("inspector_app.use", "jobs.view"), async (req, res) => {
    const id = param(req, "evidenceId");
    let stored = await ownEvidence(res.locals.actor as Actor, id);
    if (stored.data.status === "REFUSED") throw refused(stored.data);
    if (stored.data.status === "STORED") {
      res.json(stored.data);
      return;
    }
    if (stored.data.uploadId && !stored.data.joined) {
      // Join the parts first; refuse while any is missing so the app knows exactly what to send again.
      const { objectKey, uploadId, sizeBytes } = stored.data;
      const parts = await deps.storage.listParts(objectKey, uploadId).catch(async (e: unknown) => {
        // The parts are gone because an earlier try joined them and then stopped before it was recorded.
        if (e instanceof ProblemError && e.code === "upload-gone" && (await deps.storage.stat(objectKey))) return null;
        throw e;
      });
      if (parts) {
        const missing = missingParts(sizeBytes, parts);
        if (missing.length > 0) throw new ProblemError(409, "parts-missing", "Some parts have not been uploaded", `Upload part(s) ${missing.join(", ")} and complete again.`);
        await deps.storage.completeMultipart(objectKey, uploadId, parts);
      }
      stored = await deps.evidence.save(id, { ...stored.data, joined: true }, stored.version);
    }
    let file: { objectKey: string; kind: MediaKind; done?: () => Promise<void> };
    try {
      file = stored.data.joined ? { objectKey: stored.data.objectKey, kind: await checkStored(deps, { ...stored.data, phoneMedia: true }) } : await acceptUpload(deps, { ...stored.data, phoneMedia: true });
    } catch (e) {
      if (e instanceof ProblemError && e.code === "file-refused") {
        const no: EvidenceRecord = { ...stored.data, status: "REFUSED", refusal: e.message };
        await deps.evidence.save(id, no, stored.version);
      }
      throw e;
    }
    const next: EvidenceRecord = { ...stored.data, objectKey: file.objectKey, contentType: file.kind, status: "STORED", storedAt: new Date().toISOString() };
    const saved = await deps.evidence.save(id, next, stored.version, [
      newEvent("EvidenceStored", "evidence", id, { jobId: next.jobId, sha256: next.sha256 }, res.locals.correlationId),
    ]).catch(async (e: unknown) => {
      // A phone that stopped waiting asks again while the first check still runs: whichever finishes first counts.
      const now = await deps.evidence.get(id);
      if (now?.data.status === "STORED") return now;
      throw e;
    });
    await file.done?.();
    auditDetail(res, { action: "Evidence stored", entityType: "evidence", entityId: id, before: { status: stored.data.status }, after: { status: "STORED", sha256: next.sha256, jobId: next.jobId } });
    res.json(saved.data);
  });

  /** Resumable upload: which parts are in storage and which are still missing (to resume after a break). */
  router.get("/v1/evidence/:evidenceId/parts", requirePermission("inspector_app.use", "jobs.view"), async (req, res) => {
    const stored = await ownEvidence(res.locals.actor as Actor, param(req, "evidenceId"));
    const { uploadId, sizeBytes, objectKey, status, joined, refusal } = stored.data;
    if (!uploadId) throw conflict("This upload is not resumable.");
    const there = status !== "UPLOAD_PENDING" || joined === true;
    const uploaded = there ? [] : await deps.storage.listParts(objectKey, uploadId);
    res.json({
      partSize: UPLOAD_PART_BYTES,
      partCount: partCount(sizeBytes),
      uploaded: uploaded.map((p) => ({ partNumber: p.partNumber, sizeBytes: p.sizeBytes })),
      missing: there ? [] : missingParts(sizeBytes, uploaded),
      status,
      ...(refusal ? { refusal } : {}),
    });
  });

  /** A fresh signed link for one part; ask again whenever a link expires. */
  router.post("/v1/evidence/:evidenceId/parts/:partNumber", requirePermission("inspector_app.use", "jobs.view"), async (req, res) => {
    const stored = await ownEvidence(res.locals.actor as Actor, param(req, "evidenceId"));
    const { uploadId, sizeBytes, objectKey, status, joined } = stored.data;
    if (!uploadId) throw conflict("This upload is not resumable.");
    if (status === "REFUSED") throw refused(stored.data);
    if (status === "STORED" || joined) throw conflict("This file is already stored.");
    const partNumber = Number(param(req, "partNumber"));
    const size = partSize(sizeBytes, partNumber);
    if (size === null) throw new ProblemError(422, "invalid-part", "No such part", `Parts are numbered 1 to ${partCount(sizeBytes)}.`);
    const slot = await deps.storage.createPartSlot(objectKey, uploadId, partNumber, size);
    // Send the part with this Content-Type (signed for local storage, ignored by S3).
    res.status(201).json({ partNumber, sizeBytes: size, uploadUrl: slot.uploadUrl, expiresAt: slot.expiresAt, contentType: "application/octet-stream" });
  });

  /**
   * Thumbnail (SSOT 141.5): the capturing phone already makes a small JPEG; it goes up next to the photo so lists on
   * phones load a few kilobytes instead of the full file. Optional: without one the full file is served.
   */
  router.post("/v1/evidence/:evidenceId/thumbnail", requirePermission("inspector_app.use"), async (req, res) => {
    const id = param(req, "evidenceId");
    const stored = await ownEvidence(res.locals.actor as Actor, id);
    if (!stored.data.contentType.startsWith("image/")) throw new ProblemError(422, "not-an-image", "No thumbnail for this file", "Thumbnails are for photos.");
    if (stored.data.thumbnail?.status === "STORED") throw conflict("This photo already has a thumbnail.");
    const body = parse(thumbnailSchema, req.body);
    const objectKey = `${stored.data.objectKey}.thumb.jpg`;
    const slot = await deps.storage.createUploadSlot(objectKey, "image/jpeg", body.sizeBytes);
    await deps.evidence.save(id, { ...stored.data, thumbnail: { objectKey, sizeBytes: body.sizeBytes, sha256: body.sha256, status: "UPLOAD_PENDING" } }, stored.version);
    res.status(201).json({ uploadUrl: slot.uploadUrl, expiresAt: slot.expiresAt, contentType: "image/jpeg" });
  });

  router.post("/v1/evidence/:evidenceId/thumbnail/complete", requirePermission("inspector_app.use"), async (req, res) => {
    const id = param(req, "evidenceId");
    const stored = await ownEvidence(res.locals.actor as Actor, id);
    const t = stored.data.thumbnail;
    if (!t) throw conflict("Ask for a thumbnail upload first.");
    if (t.status === "STORED") {
      res.json(stored.data);
      return;
    }
    let file: Awaited<ReturnType<typeof acceptUpload>> | null = null;
    try {
      file = await acceptUpload(deps, { ...t, contentType: "image/jpeg" });
    } catch (e) {
      if (!(e instanceof ProblemError) || e.status !== 422) throw e;
    }
    if (file?.kind !== "image/jpeg") {
      if (file) await deps.storage.delete(file.objectKey);
      await deps.storage.delete(t.objectKey);
      const rest: EvidenceRecord = { ...stored.data };
      delete rest.thumbnail;
      await deps.evidence.save(id, rest, stored.version);
      throw new ProblemError(422, "invalid-thumbnail", "The thumbnail was not accepted", "It must be the JPEG declared (size and SHA-256). The photo itself is not affected.");
    }
    const saved = await deps.evidence.save(id, { ...stored.data, thumbnail: { ...t, objectKey: file.objectKey, status: "STORED" } }, stored.version);
    await file.done();
    res.json(saved.data);
  });

  router.get("/v1/evidence/:evidenceId", requirePermission("inspector_app.use", "jobs.view"), async (req, res) => {
    const stored = await ownEvidence(res.locals.actor as Actor, param(req, "evidenceId"));
    res.json(stored.data);
  });

  /** Evidence for one job, for QA ("findings beside their evidence", SSOT 140.4). */
  router.get("/v1/admin/jobs/:jobId/evidence", requirePermission("jobs.view"), async (req, res) => {
    const jobId = param(req, "jobId");
    res.json((await deps.evidence.find({ jobId })).map((e) => e.data).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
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
    // ?variant=thumb: the small JPEG when there is one, otherwise the file itself (so callers need no fallback).
    const thumb = req.query.variant === "thumb" && stored.data.thumbnail?.status === "STORED" ? stored.data.thumbnail : null;
    const stream = await deps.storage.read(thumb ? thumb.objectKey : stored.data.objectKey);
    if (!stream) throw notFound("Evidence file");
    // Office staff opening a full file; not the small previews, and not inspectors with their own jobs.
    if (!customerMayView && !thumb && actorCan(actor, "jobs.view")) await auditRead(deps.audit, res, { action: `Evidence opened: ${stored.data.jobId}`, entityType: "evidence", entityId: id });
    res.setHeader("content-type", thumb ? "image/jpeg" : stored.data.contentType);
    res.setHeader("x-evidence-variant", thumb ? "thumb" : "full");
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-disposition", `inline; filename="${stored.data.id}"`);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  });

  return router;
}
