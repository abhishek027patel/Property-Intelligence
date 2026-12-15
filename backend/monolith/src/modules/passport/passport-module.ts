import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { OWNER_ENTRY_KINDS, ownerEntryProblems, verifyProblem, type OwnerEntryInput, type PassportEntry } from "../../domain/passport-entries.ts";
import type { StoredDocument } from "../../domain/documents.ts";
import { param, parse, requirePermission, requireRole, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";
import type { PropertyRecord } from "../property/property-module.ts";

const entrySchema = z.object({
  date: z.string().date(),
  kind: z.enum(OWNER_ENTRY_KINDS),
  title: z.string().max(160),
  provider: z.string().trim().max(120).nullable(),
  actualCost: z.number().nullable(),
  warranty: z.string().trim().max(300).nullable(),
  documentIds: z.array(z.string().max(80)).max(10),
});
const verifySchema = z.object({ level: z.enum(["OWNER_REPORTED", "DOCUMENT_RECORDED"]), note: z.string().max(600) });

const todayInIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

/**
 * Owner entries in the Property Passport (SSOT 12, 130.11): the owner adds work done after the report; staff can
 * mark an entry as document recorded once an attached document supports it. Entries are withdrawn, not deleted,
 * except when the owner's account is deleted (privacy module).
 */
export function passportRouter(deps: { entries: AggregateStore<PassportEntry>; properties: AggregateStore<PropertyRecord>; documents: AggregateStore<StoredDocument> }) {
  const router = Router();

  async function ownProperty(actor: Actor, propertyId: string) {
    const property = await deps.properties.get(propertyId);
    if (!property || property.data.createdBy !== actor.id) throw notFound(`Property ${propertyId}`);
    return property;
  }

  router.post("/v1/properties/:propertyId/passport/entries", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const propertyId = param(req, "propertyId");
    await ownProperty(actor, propertyId);
    const body = parse(entrySchema, req.body) as OwnerEntryInput;
    const input: OwnerEntryInput = { ...body, title: body.title.trim(), provider: body.provider || null, warranty: body.warranty || null, documentIds: [...new Set(body.documentIds)] };
    const docs = (await deps.documents.list()).map((d) => d.data).filter((d) => d.propertyId === propertyId && d.stored).map((d) => d.id);
    const problems = ownerEntryProblems(input, todayInIndia(), docs);
    if (problems.length) throw new ProblemError(422, "invalid-passport-entry", "The record is not complete", problems.join(" "), problems.map((message) => ({ field: "entry", code: "invalid", message })));
    const id = `PE-${randomUUID().slice(0, 8).toUpperCase()}`;
    const entry: PassportEntry = { ...input, id, propertyId, ownerId: actor.id, createdAt: new Date().toISOString(), verification: "OWNER_REPORTED", verifiedBy: null, verifiedAt: null, verificationNote: null, status: "ACTIVE" };
    const saved = await deps.entries.save(id, entry, 0, [newEvent("PassportEntryAdded", "passport", id, { propertyId, kind: entry.kind, documents: entry.documentIds.length }, res.locals.correlationId)]);
    auditDetail(res, { action: "Passport entry added by the owner", entityType: "passport-entry", entityId: id, after: { propertyId, kind: entry.kind } });
    res.status(201).json(saved.data);
  });

  router.post("/v1/properties/:propertyId/passport/entries/:entryId/withdraw", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const propertyId = param(req, "propertyId");
    await ownProperty(actor, propertyId);
    const stored = await deps.entries.get(param(req, "entryId"));
    if (!stored || stored.data.propertyId !== propertyId || stored.data.ownerId !== actor.id || stored.data.status !== "ACTIVE") throw notFound(`Passport entry ${param(req, "entryId")}`);
    const saved = await deps.entries.save(stored.id, { ...stored.data, status: "WITHDRAWN" }, stored.version, [newEvent("PassportEntryWithdrawn", "passport", stored.id, { propertyId }, res.locals.correlationId)]);
    auditDetail(res, { action: "Passport entry withdrawn by the owner", entityType: "passport-entry", entityId: stored.id });
    res.json(saved.data);
  });

  router.get("/v1/admin/passport/entries", requirePermission("documents.review"), async (_req, res) => {
    const all = (await deps.entries.list()).map((e) => e.data).filter((e) => e.status === "ACTIVE");
    res.json(all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  });

  router.put("/v1/admin/passport/entries/:entryId/verification", requirePermission("documents.review"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const stored = await deps.entries.get(param(req, "entryId"));
    if (!stored) throw notFound(`Passport entry ${param(req, "entryId")}`);
    const body = parse(verifySchema, req.body);
    const problem = verifyProblem(stored.data, body.level, body.note);
    if (problem) throw new ProblemError(422, "invalid-verification", "Cannot record the check", problem);
    const next: PassportEntry = { ...stored.data, verification: body.level, verifiedBy: actor.name, verifiedAt: new Date().toISOString(), verificationNote: body.note.trim() };
    const saved = await deps.entries.save(stored.id, next, stored.version, [newEvent("PassportEntryVerified", "passport", stored.id, { level: body.level }, res.locals.correlationId)]);
    auditDetail(res, { action: body.level === "DOCUMENT_RECORDED" ? "Passport entry marked document recorded" : "Passport entry set back to owner reported", entityType: "passport-entry", entityId: stored.id, before: { verification: stored.data.verification }, after: { verification: next.verification } });
    res.json(saved.data);
  });

  return router;
}
