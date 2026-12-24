import { pageParams, setNextCursor } from "../../http/paging.ts";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import { requireFeature, type FeatureSource } from "../../http/features.ts";
import { z } from "zod";
import { DOCUMENT_TYPES, missingDocuments, statusChangeProblem, type StoredDocument } from "../../domain/documents.ts";
import { customerSummary } from "../../domain/ai-document-review.ts";
import type { PropertyDocument } from "../../domain/property.ts";
import { actorCan, param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail, auditRead, type AuditLog } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import type { MalwareScanner } from "../../platform/malware.ts";
import { acceptUpload } from "../../platform/upload-check.ts";
import type { AggregateStore } from "../../platform/store.ts";
import type { PropertyRecord } from "../property/property-module.ts";

/**
 * Property documents (SSOT 21, 140.4 Documents queue). Customers upload through signed links (same storage as
 * evidence); staff move documents through the SSOT 21 statuses and record professional review.
 * Document review is evidence intelligence, not a title guarantee.
 */

const uploadSchema = z.object({
  type: z.enum(DOCUMENT_TYPES),
  fileName: z.string().min(1).max(200),
  contentType: z.enum(["application/pdf", "image/jpeg", "image/png"]),
  sizeBytes: z.number().int().min(1).max(25 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  documentDate: z.string().date().nullable().default(null),
});
const statusSchema = z.object({
  status: z.enum(["UPLOADED", "EXTRACTED", "SOURCE_CHECKED", "MATCHED", "PROFESSIONALLY_REVIEWED", "ISSUE_IDENTIFIED", "INCOMPLETE", "EXPIRED"]),
  note: z.string().max(2000).default(""),
  reviewer: z.string().trim().max(120).nullable().default(null),
});

/** The customer-facing shape used in the workspace's Documents section. */
export function toPropertyDocument(d: StoredDocument): PropertyDocument {
  const last = d.notes[d.notes.length - 1];
  const aiSummary = customerSummary(d.aiReview);
  return {
    id: d.id,
    type: d.type,
    status: d.status,
    source: d.reviewer ? `Uploaded by you · reviewed by ${d.reviewer}` : "Uploaded by you",
    documentDate: d.documentDate,
    relatedEvent: "",
    extraction: d.status === "UPLOADED" ? "Not started" : "Complete",
    ...(last ? { note: last.text } : {}),
    ...(aiSummary ? { aiSummary } : {}),
  };
}

export function documentsRouter(deps: { audit: AuditLog; documents: AggregateStore<StoredDocument>; properties: AggregateStore<PropertyRecord>; storage: ObjectStorage; scanner: MalwareScanner; features?: FeatureSource }) {
  const router = Router();
  const reviewer = requirePermission("documents.review");

  async function propertyFor(actor: Actor, propertyId: string): Promise<PropertyRecord> {
    const p = await deps.properties.get(propertyId);
    if (!p || (p.data.createdBy !== actor.id && !actorCan(actor, "documents.review"))) throw notFound(`Property ${propertyId}`);
    return p.data;
  }
  async function docFor(actor: Actor, id: string) {
    const d = await deps.documents.get(id);
    if (!d) throw notFound(`Document ${id}`);
    await propertyFor(actor, d.data.propertyId);
    return d;
  }

  router.post("/v1/properties/:propertyId/documents/uploads", async (req, res) => {
    const actor = res.locals.actor as Actor;
    // The switch pauses customer uploads; staff can still add documents for a customer.
    if (actor.roles.includes("customer")) await requireFeature(deps.features, "documentUploads");
    const property = await propertyFor(actor, param(req, "propertyId"));
    const body = parse(uploadSchema, req.body);
    const id = `DOC-${randomUUID()}`;
    const objectKey = `properties/${property.id}/documents/${id}`;
    const slot = await deps.storage.createUploadSlot(objectKey, body.contentType, body.sizeBytes);
    const doc: StoredDocument = {
      id, propertyId: property.id, type: body.type, fileName: body.fileName, contentType: body.contentType, sizeBytes: body.sizeBytes, sha256: body.sha256, objectKey,
      stored: false, status: "UPLOADED", documentDate: body.documentDate ?? null, uploadedBy: actor.id, uploadedAt: new Date().toISOString(), reviewer: null, notes: [],
    };
    await deps.documents.save(id, doc, 0);
    res.status(201).json({ documentId: id, uploadUrl: slot.uploadUrl, expiresAt: slot.expiresAt });
  });

  router.post("/v1/documents/:documentId/complete", async (req, res) => {
    const d = await docFor(res.locals.actor as Actor, param(req, "documentId"));
    if (d.data.stored) {
      res.json(toPropertyDocument(d.data));
      return;
    }
    const { objectKey, done } = await acceptUpload(deps, d.data);
    const saved = await deps.documents.save(d.id, { ...d.data, objectKey, stored: true }, d.version, [newEvent("DocumentUploaded", "documents", d.id, { documentId: d.id, propertyId: d.data.propertyId, type: d.data.type }, res.locals.correlationId)]);
    await done();
    auditDetail(res, { action: `Document uploaded: ${d.data.type}`, entityType: "document", entityId: d.id, after: { propertyId: d.data.propertyId, type: d.data.type } });
    res.json(toPropertyDocument(saved.data));
  });

  router.get("/v1/properties/:propertyId/documents", async (req, res) => {
    const property = await propertyFor(res.locals.actor as Actor, param(req, "propertyId"));
    const docs = (await deps.documents.find({ propertyId: property.id, stored: true })).map((d) => d.data);
    res.json({ documents: docs.map(toPropertyDocument), missing: missingDocuments(docs) });
  });

  router.get("/v1/documents/:documentId/content", async (req, res) => {
    const d = await docFor(res.locals.actor as Actor, param(req, "documentId"));
    if (!d.data.stored) throw notFound(`Document ${d.id}`);
    const stream = await deps.storage.read(d.data.objectKey);
    if (!stream) throw notFound("Document file");
    if (!(res.locals.actor as Actor).roles.includes("customer")) await auditRead(deps.audit, res, { action: `Document opened: ${d.data.type}`, entityType: "document", entityId: d.id });
    res.setHeader("content-type", d.data.contentType);
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-disposition", `inline; filename="${d.id}"`);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  });

  /* ---------- staff queue ---------- */

  router.get("/v1/admin/documents", reviewer, async (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const page = pageParams(req);
    const docs = await deps.documents.find({ stored: true, ...(status ? { status } : {}) }, page);
    setNextCursor(res, docs, page);
    const propertyIds = [...new Set(docs.map((d) => d.data.propertyId))];
    const properties = await deps.properties.getMany(propertyIds);
    const titles = new Map(properties.map((p) => [p.id, `${p.data.title} · ${p.data.location}`]));
    res.json(
      docs
        .map((d) => d.data)
        .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt))
        .map((d) => ({ ...d, propertyTitle: titles.get(d.propertyId) ?? d.propertyId })),
    );
  });

  router.put("/v1/admin/documents/:documentId/status", reviewer, async (req, res) => {
    const actor = res.locals.actor as Actor;
    const d = await docFor(actor, param(req, "documentId"));
    const body = parse(statusSchema, req.body);
    const problem = statusChangeProblem(d.data, body.status, body.note ?? "", body.reviewer ?? null);
    if (problem) throw new ProblemError(422, "invalid-status-change", "Cannot change the status", problem);
    const next: StoredDocument = {
      ...d.data,
      status: body.status,
      reviewer: body.reviewer ?? d.data.reviewer,
      notes: [...d.data.notes, { at: new Date().toISOString(), author: actor.name, text: (body.note ?? "").trim() || `Status set to ${body.status}`, status: body.status }],
    };
    const saved = await deps.documents.save(d.id, next, d.version, [newEvent("DocumentStatusChanged", "documents", d.id, { documentId: d.id, status: body.status }, res.locals.correlationId)]);
    auditDetail(res, { action: `Document status: ${body.status}`, entityType: "document", entityId: d.id, before: { status: d.data.status, reviewer: d.data.reviewer }, after: { status: next.status, reviewer: next.reviewer } });
    res.json(saved.data);
  });

  return router;
}
