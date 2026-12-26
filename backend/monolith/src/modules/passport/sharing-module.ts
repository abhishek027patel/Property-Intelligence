import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import {
  correctionDecisionProblem,
  correctionProblems,
  MAX_ACTIVE_SHARES,
  ownerShareView,
  SHARE_RELATIONSHIPS,
  shareExpiry,
  shareInputProblems,
  shareStatus,
  toSharedView,
  withView,
  type PassportCorrection,
  type PassportShare,
  type ShareInput,
} from "../../domain/passport-sharing.ts";
import type { StoredDocument } from "../../domain/documents.ts";
import type { PropertyWorkspace } from "../../domain/property.ts";
import { param, parse, requirePermission, requireRole, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";
import type { PropertyRecord } from "../property/property-module.ts";

const shareSchema = z.object({
  recipientName: z.string().max(80),
  relationship: z.enum(SHARE_RELATIONSHIPS),
  scope: z.enum(["PASSPORT", "PASSPORT_AND_REPORT"]),
  includeDocuments: z.boolean(),
  days: z.number().int(),
  consent: z.boolean(),
});
const correctionSchema = z.object({ eventId: z.string().min(1).max(80), text: z.string().max(1200), documentIds: z.array(z.string().max(80)).max(5) });
const decisionSchema = z.object({ decision: z.enum(["ACCEPTED", "DECLINED"]), note: z.string().max(600) });
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const hashShareToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Opening a shared link: no account, the secret in the address is the permission. Mounted before sign-in
 * (app.ts), so nothing else may be added here.
 */
export function sharedPassportRouter(deps: { shares: AggregateStore<PassportShare>; workspaces: AggregateStore<PropertyWorkspace>; /** The report as it stands now, without the owner's purchase figures. */ current: (w: PropertyWorkspace) => Promise<PropertyWorkspace> }) {
  const router = Router();
  const gone = () => new ProblemError(410, "share-unavailable", "This link no longer works", "The owner withdrew it or it has expired. Ask them for a new link.");

  router.get("/v1/shared/passport/:token", async (req, res) => {
    res.setHeader("cache-control", "no-store");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("x-robots-tag", "noindex, nofollow");
    const token = param(req, "token");
    if (!TOKEN.test(token)) throw notFound("Link");
    const [found] = await deps.shares.find({ tokenHash: hashShareToken(token) });
    if (!found || found.data.status !== "LIVE") throw notFound("Link");
    const at = new Date().toISOString();
    if (shareStatus(found.data, at) !== "ACTIVE") throw gone();
    const workspace = await deps.workspaces.get(found.data.propertyId);
    if (!workspace) throw gone();
    const view = toSharedView(await deps.current(workspace.data), found.data);
    try {
      await deps.shares.save(found.id, withView(found.data, at), found.version, [newEvent("PassportShareViewed", "passport", found.id, { propertyId: found.data.propertyId }, res.locals.correlationId)]);
    } catch {
      // Two views at the same moment: the second is not logged rather than failing the page.
    }
    res.json(view);
  });

  return router;
}

/**
 * Passport sharing and corrections (SSOT 12, 59, 130.11). Owners create time-limited links for a named recipient,
 * see every view and withdraw links; recipients open them without an account. Owners ask for corrections; staff
 * with documents.review accept (the note is shown on the record) or decline.
 */
export function sharingRouter(deps: {
  shares: AggregateStore<PassportShare>;
  corrections: AggregateStore<PassportCorrection>;
  properties: AggregateStore<PropertyRecord>;
  workspaces: AggregateStore<PropertyWorkspace>;
  documents: AggregateStore<StoredDocument>;
  /** Where the customer site serves shared links. */
  siteUrl: string;
}) {
  const router = Router();
  const now = () => new Date().toISOString();

  async function own(actor: Actor, propertyId: string) {
    const property = await deps.properties.get(propertyId);
    if (!property || property.data.createdBy !== actor.id) throw notFound(`Property ${propertyId}`);
    const workspace = await deps.workspaces.get(propertyId);
    return { property, workspace: workspace && !workspace.data.isSample ? workspace.data : null };
  }

  const ownShare = async (actor: Actor, propertyId: string, shareId: string) => {
    const s = await deps.shares.get(shareId);
    if (!s || s.data.propertyId !== propertyId || s.data.ownerId !== actor.id || s.data.status !== "LIVE") throw notFound(`Link ${shareId}`);
    return s;
  };

  /* ---------- Owner: links ---------- */

  router.get("/v1/properties/:propertyId/passport/shares", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const propertyId = param(req, "propertyId");
    await own(actor, propertyId);
    const at = now();
    const list = (await deps.shares.find({ propertyId, ownerId: actor.id, status: "LIVE" })).map((s) => ownerShareView(s.data, at));
    res.setHeader("cache-control", "private, no-store");
    res.json(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  });

  router.post("/v1/properties/:propertyId/passport/shares", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const propertyId = param(req, "propertyId");
    const { workspace } = await own(actor, propertyId);
    if (!workspace) throw new ProblemError(409, "no-report-yet", "Nothing to share yet", "A Passport can be shared once the property has a delivered report.");
    const input = parse(shareSchema, req.body) as ShareInput;
    const problems = shareInputProblems(input);
    if (problems.length) throw new ProblemError(422, "invalid-share", "The link cannot be created", problems.join(" "), problems.map((message) => ({ field: "share", code: "invalid", message })));
    const at = now();
    const active = (await deps.shares.find({ propertyId, ownerId: actor.id, status: "LIVE" })).filter((s) => shareStatus(s.data, at) === "ACTIVE");
    if (active.length >= MAX_ACTIVE_SHARES) throw new ProblemError(422, "too-many-shares", "Too many active links", `Withdraw a link first: up to ${MAX_ACTIVE_SHARES} can be active at once.`);
    const token = randomBytes(32).toString("base64url");
    const id = `SH-${randomUUID().slice(0, 8).toUpperCase()}`;
    const share: PassportShare = {
      id, propertyId, ownerId: actor.id, recipientName: input.recipientName.trim(), relationship: input.relationship, scope: input.scope,
      includeDocuments: input.includeDocuments, createdAt: at, expiresAt: shareExpiry(at, input.days), revokedAt: null, tokenHash: hashShareToken(token), viewCount: 0, views: [], status: "LIVE",
    };
    // Events and the audit log carry the scope, never the recipient's name or the secret.
    await deps.shares.save(id, share, 0, [newEvent("PassportShared", "passport", id, { propertyId, scope: share.scope, includeDocuments: share.includeDocuments, days: input.days }, res.locals.correlationId)]);
    auditDetail(res, { action: "Passport link created by the owner", entityType: "passport-share", entityId: id, after: { propertyId, scope: share.scope, includeDocuments: share.includeDocuments, expiresAt: share.expiresAt } });
    res.setHeader("cache-control", "private, no-store");
    // The secret is returned once, here; only its hash is kept.
    res.status(201).json({ share: ownerShareView(share, at), url: `${deps.siteUrl.replace(/\/+$/, "")}/shared/passport/${token}` });
  });

  router.post("/v1/properties/:propertyId/passport/shares/:shareId/revoke", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const propertyId = param(req, "propertyId");
    await own(actor, propertyId);
    const s = await ownShare(actor, propertyId, param(req, "shareId"));
    const at = now();
    if (s.data.revokedAt) {
      res.json(ownerShareView(s.data, at));
      return;
    }
    const saved = await deps.shares.save(s.id, { ...s.data, revokedAt: at }, s.version, [newEvent("PassportShareRevoked", "passport", s.id, { propertyId }, res.locals.correlationId)]);
    auditDetail(res, { action: "Passport link withdrawn by the owner", entityType: "passport-share", entityId: s.id });
    res.json(ownerShareView(saved.data, at));
  });

  /* ---------- Owner: correction requests ---------- */

  router.get("/v1/properties/:propertyId/passport/corrections", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const propertyId = param(req, "propertyId");
    await own(actor, propertyId);
    const list = (await deps.corrections.find({ propertyId, ownerId: actor.id })).map((c) => c.data);
    res.json(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  });

  router.post("/v1/properties/:propertyId/passport/corrections", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const propertyId = param(req, "propertyId");
    const { workspace } = await own(actor, propertyId);
    if (!workspace) throw new ProblemError(409, "no-report-yet", "No Passport yet", "Corrections can be requested once the property has a delivered report.");
    const body = parse(correctionSchema, req.body);
    const input = { eventId: body.eventId, text: body.text.trim(), documentIds: [...new Set(body.documentIds)] };
    const docs = (await deps.documents.find({ propertyId, stored: true })).map((d) => d.id);
    const events = workspace.records.passport;
    const problems = correctionProblems(input, events, docs);
    const open = (await deps.corrections.find({ propertyId, eventId: input.eventId, status: "OPEN" })).length;
    if (open) problems.push("There is already an open request for this record; wait for our reply or withdraw it.");
    if (problems.length) throw new ProblemError(422, "invalid-correction", "The request is not complete", problems.join(" "), problems.map((message) => ({ field: "correction", code: "invalid", message })));
    const event = events.find((e) => e.id === input.eventId);
    const id = `PC-${randomUUID().slice(0, 8).toUpperCase()}`;
    const c: PassportCorrection = { id, propertyId, ownerId: actor.id, eventId: input.eventId, eventTitle: event?.title ?? input.eventId, text: input.text, documentIds: input.documentIds, status: "OPEN", createdAt: now(), decidedAt: null, decidedBy: null, staffNote: null };
    const saved = await deps.corrections.save(id, c, 0, [newEvent("PassportCorrectionRequested", "passport", id, { propertyId, eventId: c.eventId }, res.locals.correlationId)]);
    auditDetail(res, { action: "Passport correction requested by the owner", entityType: "passport-correction", entityId: id, after: { propertyId, eventId: c.eventId } });
    res.status(201).json(saved.data);
  });

  router.post("/v1/properties/:propertyId/passport/corrections/:correctionId/withdraw", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const propertyId = param(req, "propertyId");
    await own(actor, propertyId);
    const c = await deps.corrections.get(param(req, "correctionId"));
    if (!c || c.data.propertyId !== propertyId || c.data.ownerId !== actor.id) throw notFound(`Correction ${param(req, "correctionId")}`);
    if (c.data.status !== "OPEN") throw new ProblemError(409, "already-decided", "Already decided", "Only a request still waiting can be withdrawn.");
    const saved = await deps.corrections.save(c.id, { ...c.data, status: "WITHDRAWN" }, c.version, [newEvent("PassportCorrectionWithdrawn", "passport", c.id, { propertyId }, res.locals.correlationId)]);
    res.json(saved.data);
  });

  /* ---------- Staff: decide ---------- */

  router.get("/v1/admin/passport/corrections", requirePermission("documents.review"), async (_req, res) => {
    const list = (await deps.corrections.find({ status: "OPEN" })).map((c) => c.data);
    res.json(list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  });

  router.post("/v1/admin/passport/corrections/:correctionId/decision", requirePermission("documents.review"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const c = await deps.corrections.get(param(req, "correctionId"));
    if (!c) throw notFound(`Correction ${param(req, "correctionId")}`);
    const body = parse(decisionSchema, req.body);
    const problem = correctionDecisionProblem(c.data, body.decision, body.note);
    if (problem) throw new ProblemError(422, "invalid-decision", "Cannot record the decision", problem);
    const next: PassportCorrection = { ...c.data, status: body.decision, decidedAt: now(), decidedBy: actor.name, staffNote: body.note.trim() };
    const saved = await deps.corrections.save(c.id, next, c.version, [newEvent("PassportCorrectionDecided", "passport", c.id, { propertyId: c.data.propertyId, decision: body.decision }, res.locals.correlationId)]);
    auditDetail(res, { action: body.decision === "ACCEPTED" ? "Passport correction accepted" : "Passport correction declined", entityType: "passport-correction", entityId: c.id, after: { decision: body.decision, eventId: c.data.eventId } });
    res.json(saved.data);
  });

  return router;
}
