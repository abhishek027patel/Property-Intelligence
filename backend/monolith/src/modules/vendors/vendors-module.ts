import { randomUUID } from "node:crypto";
import { Router, type Response } from "express";
import { z } from "zod";
import type { EvidenceRecord } from "../evidence/evidence-module.ts";
import type { OpsJob } from "../../domain/operations.ts";
import type { PassportEntry } from "../../domain/passport-entries.ts";
import { cityOf } from "../../domain/cost-library.ts";
import { designQuoteProblems, estimateForParts, linesForTrade, MAX_QUOTE_PARTS, requestTitle, sharedPart } from "../../domain/design-quotes.ts";
import type { PropertyWorkspace } from "../../domain/property.ts";
import {
  acceptProblem,
  addDays,
  againstEstimate,
  applyProjectAction,
  applyVendorDecision,
  canQuoteProblem,
  standingProblem,
  confirmedCompletions,
  leadView,
  matchVendors,
  MAX_SHARED_PHOTOS,
  LEAD_DAYS,
  projectActionProblem,
  projectToPassportEvent,
  QUOTE_DISCLOSURE,
  quoteProblems,
  quoteRequestProblems,
  quoteTotal,
  requestStatus,
  SERVICE_CATEGORIES,
  VENDOR_DOCUMENT_KINDS,
  vendorDecisionProblem,
  vendorProfileProblems,
  vendorStates,
  type Project,
  type ProjectAction,
  type ProjectActor,
  type Quote,
  type QuoteRequest,
  type Vendor,
  type VendorDecision,
} from "../../domain/vendors.ts";
import { actorCan, param, parse, requirePermission, requireRole, type Actor } from "../../http/middleware.ts";
import { pageParams, setNextCursor } from "../../http/paging.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail, auditRead, type AuditLog } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import type { MalwareScanner } from "../../platform/malware.ts";
import { acceptUpload } from "../../platform/upload-check.ts";
import { findEvery, saveTogether, type AggregateStore, type Stored } from "../../platform/store.ts";
import type { DesignQuoteSource } from "../design/design-quote-source.ts";
import type { PropertyRecord } from "../property/property-module.ts";

/** A file a vendor uploaded: a credential for checks, an invoice, or completion evidence. */
export type PartnerFile = {
  id: string;
  vendorId: string;
  purpose: "credential" | "invoice" | "completion";
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  objectKey: string;
  stored: boolean;
  uploadedAt: string;
  /** Never finished, so what had arrived was deleted (upload-cleanup.ts). */
  clearedAt?: string;
};

export type VendorStores = {
  vendors: AggregateStore<Vendor>;
  quoteRequests: AggregateStore<QuoteRequest>;
  quotes: AggregateStore<Quote>;
  vendorProjects: AggregateStore<Project>;
  partnerFiles: AggregateStore<PartnerFile>;
};

type Deps = VendorStores & {
  audit: AuditLog;
  properties: AggregateStore<PropertyRecord>;
  workspaces: AggregateStore<PropertyWorkspace>;
  evidence: AggregateStore<EvidenceRecord>;
  jobs: AggregateStore<OpsJob>;
  passportEntries: AggregateStore<PassportEntry>;
  storage: ObjectStorage;
  scanner: MalwareScanner;
  /** Designs a customer can ask quotes for (SSOT 137.10). */
  designs: DesignQuoteSource;
};

const todayInIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const shortId = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8).toUpperCase()}`;
const invalid = (code: string, title: string, problems: string[]) =>
  new ProblemError(422, code, title, problems.join(" "), problems.map((message) => ({ field: "body", code: "invalid", message })));

/* ---------------- Request bodies ---------------- */

const profileSchema = z.object({
  businessName: z.string().trim().max(120),
  contactName: z.string().trim().max(80),
  phone: z.string().trim().max(20),
  gstin: z.string().trim().toUpperCase().max(15).nullable(),
  categories: z.array(z.enum(SERVICE_CATEGORIES)).max(SERVICE_CATEGORIES.length),
  cities: z.array(z.string().trim().min(2).max(60)).max(20),
  yearsInBusiness: z.number().int().nullable(),
  about: z.string().max(1200),
});
const uploadSchema = z.object({
  purpose: z.enum(["credential", "invoice", "completion"]),
  fileName: z.string().trim().min(1).max(160),
  contentType: z.enum(["application/pdf", "image/jpeg", "image/png"]),
  sizeBytes: z.number().int().positive().max(20 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const documentSchema = z.object({ fileId: z.string().max(60), kind: z.enum(VENDOR_DOCUMENT_KINDS) });
const decisionSchema: z.ZodType<VendorDecision> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("VERIFY_BUSINESS"), note: z.string().max(600) }),
  z.object({ type: z.literal("ADD_LICENCE"), category: z.enum(SERVICE_CATEGORIES), number: z.string().max(60), authority: z.string().max(120), expiresOn: z.string().date().nullable(), note: z.string().max(600) }),
  z.object({ type: z.literal("APPROVE"), note: z.string().max(600) }),
  z.object({ type: z.literal("SUSPEND"), reason: z.string().max(600) }),
  z.object({ type: z.literal("REINSTATE"), note: z.string().max(600) }),
]);
const requestSchema = z.object({
  findingId: z.string().max(60).nullable(),
  category: z.enum(SERVICE_CATEGORIES),
  title: z.string().max(140),
  scope: z.string().max(2400),
  sharedEvidenceIds: z.array(z.string().max(80)).max(MAX_SHARED_PHOTOS + 4),
  consent: z.boolean(),
});
const designRequestSchema = z.object({
  version: z.number().int().positive(),
  category: z.enum(SERVICE_CATEGORIES),
  partIds: z.array(z.string().max(80)).max(MAX_QUOTE_PARTS + 20),
  city: z.string().trim().max(60).default(""),
  note: z.string().trim().max(1200).default(""),
  consent: z.boolean(),
});
const acceptSchema = z.object({ quoteId: z.string().max(60), phone: z.string().trim().regex(/^\+91[6-9]\d{9}$/, "Use an Indian mobile number, like +919876543210.").nullable().default(null) });
const quoteSchema = z.object({
  lines: z.array(z.object({ description: z.string().max(200), amountInr: z.number() })).max(25),
  gstIncluded: z.boolean(),
  validUntil: z.string().max(10),
  startWithinDays: z.number(),
  durationDays: z.number(),
  warrantyMonths: z.number(),
  warrantyTerms: z.string().max(600),
  notes: z.string().max(1200),
});
const actionSchema: z.ZodType<ProjectAction> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("SET_MILESTONES"), milestones: z.array(z.object({ title: z.string().max(120), amountInr: z.number(), dueOn: z.string().max(10) })).max(14) }),
  z.object({ type: z.literal("START") }),
  z.object({ type: z.literal("MILESTONE_DONE"), milestoneId: z.string().max(60) }),
  z.object({ type: z.literal("CONFIRM_MILESTONE"), milestoneId: z.string().max(60) }),
  z.object({ type: z.literal("ADD_INVOICE"), number: z.string().max(40), milestoneId: z.string().max(60).nullable(), amountInr: z.number(), gstInr: z.number(), issuedOn: z.string().max(10), fileId: z.string().max(60).nullable() }),
  z.object({ type: z.literal("MARK_INVOICE_PAID"), invoiceId: z.string().max(60), paidOn: z.string().max(10) }),
  z.object({ type: z.literal("DISPUTE_INVOICE"), invoiceId: z.string().max(60), reason: z.string().max(600) }),
  z.object({ type: z.literal("ADD_COMPLETION_FILE"), fileId: z.string().max(60), fileName: z.string().max(160), note: z.string().max(300) }),
  z.object({ type: z.literal("MARK_COMPLETED"), note: z.string().max(1200) }),
  z.object({ type: z.literal("CONFIRM_COMPLETION") }),
  z.object({ type: z.literal("DISPUTE"), reason: z.string().max(1200) }),
  z.object({ type: z.literal("RESOLVE_DISPUTE"), outcome: z.enum(["CONTINUE", "CONFIRM_COMPLETION", "CANCEL"]), note: z.string().max(1200) }),
  z.object({ type: z.literal("CANCEL"), reason: z.string().max(600) }),
]);

/**
 * Vendors (SSOT 37, A.22; rules in packages/domain/src/vendors.ts).
 *   /v1/partner/…          the vendor's own portal (partner realm, role vendor)
 *   /v1/properties/…, /v1/quote-requests/…, /v1/projects/…   the customer: ask for quotes, compare, accept, follow the work
 *   /v1/admin/vendors…     staff: check and approve vendors, start requests for customers, settle disputes
 * Vendors never see a customer's identity before acceptance, nor the platform estimate.
 */
export function vendorsRouter(deps: Deps) {
  const router = Router();
  const vendor = requireRole("vendor");
  const customer = requireRole("customer");

  /* ---------- helpers ---------- */

  async function myVendor(actor: Actor) {
    const [mine] = await deps.vendors.find({ userId: actor.id }, { limit: 1 });
    if (!mine) throw new ProblemError(404, "vendor-not-registered", "Register your business first");
    return mine;
  }
  async function completionsOf(vendorId: string) {
    return confirmedCompletions((await findEvery(deps.vendorProjects, { vendorId, status: "COMPLETION_CONFIRMED" })).map((p) => p.data), vendorId);
  }
  async function vendorWithStates(v: Vendor) {
    return { ...v, states: vendorStates(v, await completionsOf(v.id), todayInIndia()) };
  }
  async function ownProperty(actor: Actor, propertyId: string) {
    const p = await deps.properties.get(propertyId);
    if (!p || p.data.createdBy !== actor.id) throw notFound(`Property ${propertyId}`);
    return p.data;
  }
  async function projectFor(actor: Actor, id: string): Promise<{ stored: Stored<Project>; as: ProjectActor }> {
    const stored = await deps.vendorProjects.get(id);
    if (!stored) throw notFound(`Project ${id}`);
    if (actor.roles.includes("vendor")) {
      const mine = await myVendor(actor);
      if (stored.data.vendorId !== mine.id) throw notFound(`Project ${id}`);
      return { stored, as: "vendor" };
    }
    if (actor.roles.includes("customer")) {
      if (stored.data.customerId !== actor.id) throw notFound(`Project ${id}`);
      return { stored, as: "customer" };
    }
    if (actorCan(actor, "vendors.view") || actorCan(actor, "vendor_projects.resolve")) return { stored, as: "staff" };
    throw notFound(`Project ${id}`);
  }

  /** Creates a request for a property's finding and invites up to five eligible vendors (neutral order). */
  async function createRequest(res: Response, property: PropertyRecord, body: z.infer<typeof requestSchema>, startedBy: "customer" | "staff") {
    const workspace = await deps.workspaces.get(property.id);
    const finding = body.findingId ? workspace?.data.report.findings.find((f) => f.id === body.findingId) : null;
    if (body.findingId && !finding) throw notFound(`Finding ${body.findingId}`);
    const allowed = finding ? finding.evidence.map((e) => e.id) : [];
    const problems = quoteRequestProblems({ ...body, sharedEvidenceIds: [...new Set(body.sharedEvidenceIds)] }, allowed);
    if (problems.length) throw invalid("invalid-quote-request", "The request is not complete", problems);
    const id = shortId("QR");
    const now = new Date().toISOString();
    const vendors = (await findEvery(deps.vendors, {})).map((v) => v.data);
    const invited = matchVendors(vendors, { id, category: body.category, city: property.location }, todayInIndia());
    if (invited.length === 0) {
      throw new ProblemError(422, "no-vendors", "No approved vendors yet", `No approved ${body.category.toLowerCase()} vendors work in ${property.location} yet. Your platform estimate still applies; we will add vendors there.`);
    }
    const request: QuoteRequest = {
      id,
      propertyId: property.id,
      customerId: property.createdBy,
      startedBy,
      findingId: body.findingId,
      category: body.category,
      city: property.location,
      propertyType: property.type,
      title: body.title.trim(),
      scope: body.scope.trim(),
      sharedEvidence: finding ? finding.evidence.filter((e) => body.sharedEvidenceIds.includes(e.id)).map((e) => ({ id: e.id, label: e.caption })) : [],
      estimate: finding?.estimate ?? null,
      estimateBasis: finding?.estimateBasis ?? null,
      consentAt: now,
      invitedVendorIds: invited.map((v) => v.id),
      status: "OPEN",
      createdAt: now,
      expiresAt: addDays(now, LEAD_DAYS),
      acceptedQuoteId: null,
      closedReason: null,
    };
    const saved = await deps.quoteRequests.save(id, request, 0, [
      newEvent("QuoteRequested", "partners", id, { requestId: id, category: request.category, invited: invited.length, startedBy }, res.locals.correlationId),
    ]);
    auditDetail(res, { action: `Quote request started (${startedBy})`, entityType: "quote-request", entityId: id, after: { propertyId: property.id, category: request.category, invited: invited.length } });
    return saved.data;
  }

  /** Asks the makers of one trade to quote on parts of a design. The request keeps its own copy of the parts. */
  async function createDesignRequest(res: Response, actor: Actor, designId: string, body: z.infer<typeof designRequestSchema>) {
    const d = await deps.designs(actor.id, designId);
    if (!d) throw notFound("Design");
    const city = body.city || (d.property ? cityOf(d.property.location) : "");
    const list = await d.parts(body.version, city);
    if (!list) throw notFound(`Version ${body.version}`);
    const input = { ...body, city, partIds: [...new Set(body.partIds)] };
    const problems = designQuoteProblems(input, list.lines);
    if (problems.length) throw invalid("invalid-quote-request", "The request is not complete", problems);
    const now = new Date().toISOString();
    const open = (await findEvery(deps.quoteRequests, { designId, customerId: actor.id })).some((r) => r.data.category === body.category && requestStatus(r.data, now) === "OPEN");
    if (open) throw conflict(`You already have an open ${body.category.toLowerCase()} request for this design. Close it to ask again.`);
    const id = shortId("QR");
    const invited = matchVendors((await findEvery(deps.vendors, {})).map((v) => v.data), { id, category: body.category, city }, todayInIndia());
    if (!invited.length) throw new ProblemError(422, "no-vendors", "No approved makers yet", `No approved ${body.category.toLowerCase()} makers work in ${city} yet. You can download the parts list and share it yourself.`);
    const lines = linesForTrade(list.lines, body.category).filter((l) => input.partIds.includes(l.id)), parts = lines.map(sharedPart), estimate = estimateForParts(lines);
    const request: QuoteRequest = {
      id,
      propertyId: d.property?.id ?? null,
      customerId: actor.id,
      startedBy: "customer",
      findingId: null,
      designId,
      design: { designId, version: body.version, approximate: list.approximate, parts },
      category: body.category,
      city,
      propertyType: d.property?.type ?? "Home",
      title: requestTitle(body.category, parts),
      scope: body.note || "Please quote for the parts below, with delivery and fitting.",
      sharedEvidence: [],
      estimate: estimate?.range ?? null,
      estimateBasis: estimate?.basis ?? null,
      consentAt: now,
      invitedVendorIds: invited.map((v) => v.id),
      status: "OPEN",
      createdAt: now,
      expiresAt: addDays(now, LEAD_DAYS),
      acceptedQuoteId: null,
      closedReason: null,
    };
    const saved = await deps.quoteRequests.save(id, request, 0, [
      newEvent("QuoteRequested", "partners", id, { requestId: id, category: request.category, invited: invited.length, startedBy: "customer" }, res.locals.correlationId),
      newEvent("DesignApprovedForQuote", "design", designId, { designId, version: body.version, requestId: id }, res.locals.correlationId),
    ]);
    auditDetail(res, { action: "Quote request started from a design; the owner agreed to share the parts", entityType: "quote-request", entityId: id, after: { designId, version: body.version, category: request.category, parts: parts.length, invited: invited.length } });
    return saved.data;
  }

  /** A request with its quotes as the customer sees them: the vendor's five states beside each price. */
  async function customerRequestView(request: QuoteRequest) {
    const now = new Date().toISOString();
    const quotes = (await findEvery(deps.quotes, { requestId: request.id })).map((q) => q.data).filter((q) => q.status !== "WITHDRAWN");
    const vendors = new Map((await deps.vendors.getMany([...new Set(quotes.map((q) => q.vendorId))])).map((v) => [v.id, v.data]));
    const states = new Map(await Promise.all([...vendors.values()].map(async (v) => [v.id, vendorStates(v, await completionsOf(v.id), todayInIndia())] as const)));
    return {
      ...request,
      status: requestStatus(request, now),
      invitedCount: request.invitedVendorIds.length,
      invitedVendorIds: undefined,
      disclosure: QUOTE_DISCLOSURE,
      quotes: quotes
        .sort((a, b) => a.totalInr - b.totalInr)
        .map((q) => ({ ...q, againstEstimate: againstEstimate(q.totalInr, request.estimate), vendorStates: states.get(q.vendorId) ?? null, vendorCategories: vendors.get(q.vendorId)?.categories ?? [] })),
    };
  }

  async function streamFile(res: Response, objectKey: string, contentType: string, name: string) {
    const stream = await deps.storage.read(objectKey);
    if (!stream) throw notFound("File");
    res.setHeader("content-type", contentType);
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("content-disposition", `inline; filename="${name}"`);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  }

  async function runAction(res: Response, actor: Actor, id: string, action: ProjectAction) {
    const { stored, as } = await projectFor(actor, id);
    if (as === "staff" && !actorCan(actor, "vendor_projects.resolve")) throw new ProblemError(403, "forbidden", "Not allowed for this role");
    if (action.type === "ADD_COMPLETION_FILE" || (action.type === "ADD_INVOICE" && action.fileId)) {
      const fileId = action.type === "ADD_COMPLETION_FILE" ? action.fileId : action.fileId!;
      const file = await deps.partnerFiles.get(fileId);
      if (!file || file.data.vendorId !== stored.data.vendorId || !file.data.stored) throw new ProblemError(422, "unknown-file", "Upload the file first");
    }
    const problem = projectActionProblem(stored.data, action, as, todayInIndia());
    if (problem) throw new ProblemError(409, "project-action-refused", "That cannot be done now", problem);
    const now = new Date().toISOString();
    let next = applyProjectAction(stored.data, action, as === "staff" ? actor.name : as, now, () => shortId("PI"));
    const confirmed = next.status === "COMPLETION_CONFIRMED" && stored.data.status !== "COMPLETION_CONFIRMED";
    if (confirmed && next.propertyId) {
      // The confirmed work joins the property's Passport as an owner-reported repair with the vendor named.
      const event = projectToPassportEvent(next);
      const entryId = `PE-${next.id}`;
      const entry: PassportEntry = {
        id: entryId,
        propertyId: next.propertyId,
        ownerId: next.customerId,
        date: event.date,
        kind: event.kind === "Renovation" ? "Renovation" : "Repair",
        title: next.title,
        provider: next.vendorName,
        actualCost: event.actualCost,
        warranty: event.warranty,
        documentIds: [],
        createdAt: now,
        verification: "OWNER_REPORTED",
        verifiedBy: null,
        verifiedAt: null,
        verificationNote: null,
        status: "ACTIVE",
      };
      if (!(await deps.passportEntries.get(entryId))) await deps.passportEntries.save(entryId, entry, 0, [newEvent("PassportEntryAdded", "passport", entryId, { propertyId: next.propertyId, kind: entry.kind, source: "vendor-project" }, res.locals.correlationId)]);
      next = { ...next, passportEntryId: entryId };
    }
    const saved = await deps.vendorProjects.save(stored.id, next, stored.version, [
      newEvent("VendorProjectUpdated", "partners", stored.id, { projectId: stored.id, action: action.type, status: next.status }, res.locals.correlationId),
    ]);
    auditDetail(res, { action: `Vendor project: ${action.type.toLowerCase().replace(/_/g, " ")}`, entityType: "vendor-project", entityId: stored.id, before: { status: stored.data.status }, after: { status: next.status } });
    return saved.data;
  }

  /** What a vendor sees of a project: everything, since the customer accepted and shared their contact. */
  const projectForVendor = (p: Project) => ({ ...p, customerId: undefined });

  /* ---------- vendor portal (Partner BFF) ---------- */

  router.get("/v1/partner/me", vendor, async (_req, res) => {
    res.json(await vendorWithStates((await myVendor(res.locals.actor as Actor)).data));
  });

  router.post("/v1/partner/me", vendor, async (req, res) => {
    const actor = res.locals.actor as Actor;
    if ((await deps.vendors.find({ userId: actor.id }, { limit: 1 })).length) throw conflict("Your business is already registered.");
    const body = parse(profileSchema, req.body);
    const problems = vendorProfileProblems(body);
    if (problems.length) throw invalid("invalid-vendor-profile", "The profile is not complete", problems);
    const id = shortId("V");
    const now = new Date().toISOString();
    const v: Vendor = { ...body, id, userId: actor.id, email: actor.email ?? null, createdAt: now, updatedAt: now, documents: [], businessVerified: null, licences: [], platformApproved: null, suspended: null };
    await deps.vendors.save(id, v, 0, [newEvent("VendorRegistered", "partners", id, { vendorId: id, categories: v.categories.length }, res.locals.correlationId)]);
    auditDetail(res, { action: "Vendor registered", entityType: "vendor", entityId: id });
    res.status(201).json(await vendorWithStates(v));
  });

  router.put("/v1/partner/me", vendor, async (req, res) => {
    const stored = await myVendor(res.locals.actor as Actor);
    const body = parse(profileSchema, req.body);
    const problems = vendorProfileProblems(body);
    if (problems.length) throw invalid("invalid-vendor-profile", "The profile is not complete", problems);
    // A new business name or GSTIN must be checked again before leads continue.
    const identityChanged = body.businessName !== stored.data.businessName || body.gstin !== stored.data.gstin;
    const next: Vendor = { ...stored.data, ...body, updatedAt: new Date().toISOString(), businessVerified: identityChanged ? null : stored.data.businessVerified };
    await deps.vendors.save(stored.id, next, stored.version);
    auditDetail(res, { action: identityChanged ? "Vendor profile changed (business identity, check again)" : "Vendor profile changed", entityType: "vendor", entityId: stored.id });
    res.json(await vendorWithStates(next));
  });

  router.post("/v1/partner/files", vendor, async (req, res) => {
    const me = await myVendor(res.locals.actor as Actor);
    const body = parse(uploadSchema, req.body);
    const id = shortId("PF");
    const objectKey = `partners/${me.id}/${id}`;
    const slot = await deps.storage.createUploadSlot(objectKey, body.contentType, body.sizeBytes);
    const file: PartnerFile = { id, vendorId: me.id, ...body, objectKey, stored: false, uploadedAt: new Date().toISOString() };
    await deps.partnerFiles.save(id, file, 0);
    res.status(201).json({ fileId: id, uploadUrl: slot.uploadUrl, expiresAt: slot.expiresAt });
  });

  router.post("/v1/partner/files/:fileId/complete", vendor, async (req, res) => {
    const me = await myVendor(res.locals.actor as Actor);
    const f = await deps.partnerFiles.get(param(req, "fileId"));
    if (!f || f.data.vendorId !== me.id) throw notFound("File");
    if (!f.data.stored) {
      const { objectKey, done } = await acceptUpload(deps, f.data);
      await deps.partnerFiles.save(f.id, { ...f.data, objectKey, stored: true }, f.version);
      await done();
    }
    res.json({ fileId: f.id, fileName: f.data.fileName, purpose: f.data.purpose });
  });

  router.post("/v1/partner/me/documents", vendor, async (req, res) => {
    const stored = await myVendor(res.locals.actor as Actor);
    const body = parse(documentSchema, req.body);
    const file = await deps.partnerFiles.get(body.fileId);
    if (!file || file.data.vendorId !== stored.id || !file.data.stored || file.data.purpose !== "credential") throw new ProblemError(422, "unknown-file", "Upload the document first");
    if (stored.data.documents.length >= 20) throw conflict("At most 20 documents.");
    const next: Vendor = { ...stored.data, documents: [...stored.data.documents.filter((d) => d.fileId !== file.id), { fileId: file.id, kind: body.kind, fileName: file.data.fileName, uploadedAt: file.data.uploadedAt }], updatedAt: new Date().toISOString() };
    await deps.vendors.save(stored.id, next, stored.version);
    auditDetail(res, { action: `Vendor document added: ${body.kind}`, entityType: "vendor", entityId: stored.id });
    res.json(await vendorWithStates(next));
  });

  router.get("/v1/partner/leads", vendor, async (_req, res) => {
    const me = await myVendor(res.locals.actor as Actor);
    const now = new Date().toISOString();
    const [requests, quotes] = await Promise.all([findEvery(deps.quoteRequests, { invitedVendorIds: [me.id] }), findEvery(deps.quotes, { vendorId: me.id })]);
    const latest = new Map<string, Quote>();
    for (const q of quotes.map((x) => x.data)) if (!latest.has(q.requestId) || latest.get(q.requestId)!.version < q.version) latest.set(q.requestId, q);
    res.json(
      requests
        .map((r) => ({ ...leadView(r.data), status: requestStatus(r.data, now), myQuote: latest.get(r.id) ?? null }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  });

  router.get("/v1/partner/leads/:requestId", vendor, async (req, res) => {
    const me = await myVendor(res.locals.actor as Actor);
    const r = await deps.quoteRequests.get(param(req, "requestId"));
    if (!r || !r.data.invitedVendorIds.includes(me.id)) throw notFound("Lead");
    const quotes = (await findEvery(deps.quotes, { requestId: r.id, vendorId: me.id })).map((q) => q.data).sort((a, b) => b.version - a.version);
    res.json({ ...leadView(r.data), status: requestStatus(r.data, new Date().toISOString()), myQuotes: quotes });
  });

  router.get("/v1/partner/leads/:requestId/evidence/:evidenceId/content", vendor, async (req, res) => {
    const me = await myVendor(res.locals.actor as Actor);
    const r = await deps.quoteRequests.get(param(req, "requestId"));
    const evidenceId = param(req, "evidenceId");
    if (!r || !r.data.invitedVendorIds.includes(me.id) || !r.data.sharedEvidence.some((e) => e.id === evidenceId)) throw notFound("Photo");
    const standing = standingProblem(me.data, r.data.category, todayInIndia());
    if (standing) throw new ProblemError(403, "not-approved", "Photos are not available", standing);
    const e = await deps.evidence.get(evidenceId);
    if (!e || e.data.status !== "STORED") throw notFound("Photo");
    await streamFile(res, e.data.objectKey, e.data.contentType, e.id);
  });

  router.post("/v1/partner/leads/:requestId/quotes", vendor, async (req, res) => {
    const me = await myVendor(res.locals.actor as Actor);
    const r = await deps.quoteRequests.get(param(req, "requestId"));
    if (!r || !r.data.invitedVendorIds.includes(me.id)) throw notFound("Lead");
    const now = new Date().toISOString();
    const refused = canQuoteProblem(r.data, me.data, now, todayInIndia());
    if (refused) throw conflict(refused);
    const body = parse(quoteSchema, req.body);
    const problems = quoteProblems(body, todayInIndia());
    if (problems.length) throw invalid("invalid-quote", "The quote is not complete", problems);
    // A revised quote replaces the current one.
    const previous = (await findEvery(deps.quotes, { requestId: r.id, vendorId: me.id })).sort((a, b) => b.data.version - a.data.version);
    for (const p of previous.filter((q) => q.data.status === "SUBMITTED")) await deps.quotes.save(p.id, { ...p.data, status: "WITHDRAWN", decidedAt: now }, p.version);
    const id = shortId("Q");
    const quote: Quote = { ...body, lines: body.lines.map((l) => ({ description: l.description.trim(), amountInr: l.amountInr })), id, requestId: r.id, vendorId: me.id, vendorName: me.data.businessName, version: (previous[0]?.data.version ?? 0) + 1, totalInr: quoteTotal(body.lines), status: "SUBMITTED", submittedAt: now, decidedAt: null };
    const saved = await deps.quotes.save(id, quote, 0, [newEvent("VendorQuoteReceived", "partners", id, { requestId: r.id, vendorId: me.id, version: quote.version }, res.locals.correlationId)]);
    auditDetail(res, { action: `Quote sent (version ${quote.version})`, entityType: "quote", entityId: id, after: { requestId: r.id, totalInr: quote.totalInr } });
    res.status(201).json(saved.data);
  });

  router.post("/v1/partner/quotes/:quoteId/withdraw", vendor, async (req, res) => {
    const me = await myVendor(res.locals.actor as Actor);
    const q = await deps.quotes.get(param(req, "quoteId"));
    if (!q || q.data.vendorId !== me.id) throw notFound("Quote");
    if (q.data.status !== "SUBMITTED") throw conflict("Only a current quote can be withdrawn.");
    const saved = await deps.quotes.save(q.id, { ...q.data, status: "WITHDRAWN", decidedAt: new Date().toISOString() }, q.version);
    auditDetail(res, { action: "Quote withdrawn", entityType: "quote", entityId: q.id });
    res.json(saved.data);
  });

  router.get("/v1/partner/projects", vendor, async (_req, res) => {
    const me = await myVendor(res.locals.actor as Actor);
    res.json((await findEvery(deps.vendorProjects, { vendorId: me.id })).map((p) => projectForVendor(p.data)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  });

  router.get("/v1/partner/projects/:projectId", vendor, async (req, res) => {
    const { stored } = await projectFor(res.locals.actor as Actor, param(req, "projectId"));
    res.json(projectForVendor(stored.data));
  });

  router.post("/v1/partner/projects/:projectId/actions", vendor, async (req, res) => {
    const saved = await runAction(res, res.locals.actor as Actor, param(req, "projectId"), parse(actionSchema, req.body));
    res.json(projectForVendor(saved));
  });

  /** A vendor's own file, a file on a project the customer can see, or any vendor file for staff. */
  router.get("/v1/partner-files/:fileId/content", async (req, res) => {
    const actor = res.locals.actor as Actor;
    const f = await deps.partnerFiles.get(param(req, "fileId"));
    if (!f || !f.data.stored) throw notFound("File");
    const staff = actorCan(actor, "vendors.view");
    let allowed = staff;
    if (!allowed && actor.roles.includes("vendor")) allowed = (await myVendor(actor)).id === f.data.vendorId;
    if (!allowed && actor.roles.includes("customer")) {
      const projects = (await findEvery(deps.vendorProjects, { customerId: actor.id, vendorId: f.data.vendorId })).map((p) => p.data);
      allowed = projects.some((p) => p.completion.some((c) => c.fileId === f.id) || p.invoices.some((i) => i.fileId === f.id));
    }
    if (!allowed) throw notFound("File");
    if (staff) await auditRead(deps.audit, res, { action: `Vendor file opened: ${f.data.purpose}`, entityType: "vendor-file", entityId: f.id });
    await streamFile(res, f.data.objectKey, f.data.contentType, f.id);
  });

  /* ---------- customer ---------- */

  router.post("/v1/properties/:propertyId/quote-requests", customer, async (req, res) => {
    const property = await ownProperty(res.locals.actor as Actor, param(req, "propertyId"));
    const request = await createRequest(res, property, parse(requestSchema, req.body), "customer");
    res.status(201).json(await customerRequestView(request));
  });

  router.get("/v1/properties/:propertyId/quote-requests", customer, async (req, res) => {
    const property = await ownProperty(res.locals.actor as Actor, param(req, "propertyId"));
    const requests = (await findEvery(deps.quoteRequests, { propertyId: property.id })).map((r) => r.data).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json(await Promise.all(requests.map(customerRequestView)));
  });

  router.post("/v1/designs/:designId/quote-requests", customer, async (req, res) => {
    const request = await createDesignRequest(res, res.locals.actor as Actor, param(req, "designId"), parse(designRequestSchema, req.body));
    res.status(201).json(await customerRequestView(request));
  });

  router.get("/v1/designs/:designId/quote-requests", customer, async (req, res) => {
    const actor = res.locals.actor as Actor, designId = param(req, "designId");
    if (!(await deps.designs(actor.id, designId))) throw notFound("Design");
    const requests = (await findEvery(deps.quoteRequests, { designId, customerId: actor.id })).map((r) => r.data).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const projects = (await findEvery(deps.vendorProjects, { customerId: actor.id })).map((p) => p.data).filter((p) => requests.some((r) => r.id === p.requestId));
    res.setHeader("cache-control", "private, no-store");
    res.json({ requests: await Promise.all(requests.map(customerRequestView)), projects });
  });

  router.post("/v1/quote-requests/:requestId/accept", customer, async (req, res) => {
    const actor = res.locals.actor as Actor;
    const r = await deps.quoteRequests.get(param(req, "requestId"));
    if (!r || r.data.customerId !== actor.id) throw notFound("Quote request");
    const { quoteId, phone } = parse(acceptSchema, req.body);
    const q = await deps.quotes.get(quoteId);
    if (!q) throw notFound("Quote");
    const now = new Date().toISOString();
    const problem = acceptProblem(r.data, q.data, (await deps.vendors.get(q.data.vendorId))?.data ?? null, now, todayInIndia());
    if (problem) throw conflict(problem);
    // Contact is shared now, and only with this vendor: name, and the phone and e-mail given when booking.
    const [booking] = r.data.propertyId ? (await deps.jobs.find({ customerId: actor.id, propertyId: r.data.propertyId }, { limit: 1 })).map((j) => j.data) : [];
    const contact = { name: actor.name, phone: phone ?? booking?.customerPhone ?? null, email: actor.email ?? booking?.customerEmail ?? null, sharedAt: now };
    // A design may have no booking behind it, so there may be nothing for the maker to call or write to.
    if (r.data.designId && !contact.phone && !contact.email) throw new ProblemError(422, "contact-needed", "Add a phone number", "The maker needs a way to reach you. Add your mobile number.", [{ field: "phone", code: "required", message: "Add your mobile number." }]);
    const project: Project = {
      id: shortId("PRJ"),
      requestId: r.id,
      quoteId: q.id,
      vendorId: q.data.vendorId,
      vendorName: q.data.vendorName,
      customerId: actor.id,
      propertyId: r.data.propertyId,
      title: r.data.title,
      category: r.data.category,
      contractInr: q.data.totalInr,
      warrantyMonths: q.data.warrantyMonths,
      warrantyTerms: q.data.warrantyTerms,
      status: "AGREED",
      milestones: [],
      invoices: [],
      completion: [],
      completionNote: "",
      customerContact: contact,
      warranty: null,
      disputeReason: null,
      passportEntryId: null,
      createdAt: now,
      history: [{ at: now, by: "customer", action: `Quote version ${q.data.version} accepted; contact shared with the vendor` }],
    };
    const others = (await findEvery(deps.quotes, { requestId: r.id, status: "SUBMITTED" })).filter((other) => other.id !== q.id);
    await saveTogether([
      deps.quoteRequests.change(r.id, { ...r.data, status: "ACCEPTED", acceptedQuoteId: q.id }, r.version),
      deps.quotes.change(q.id, { ...q.data, status: "ACCEPTED", decidedAt: now }, q.version),
      ...others.map((other) => deps.quotes.change(other.id, { ...other.data, status: "DECLINED", decidedAt: now }, other.version)),
      deps.vendorProjects.change(project.id, project, 0, [newEvent("VendorQuoteAccepted", "partners", project.id, { requestId: r.id, quoteId: q.id, vendorId: q.data.vendorId }, res.locals.correlationId)]),
    ]);
    auditDetail(res, { action: "Quote accepted; contact shared with the vendor", entityType: "quote-request", entityId: r.id, after: { quoteId: q.id, projectId: project.id } });
    res.status(201).json(project);
  });

  router.post("/v1/quote-requests/:requestId/close", customer, async (req, res) => {
    const actor = res.locals.actor as Actor;
    const r = await deps.quoteRequests.get(param(req, "requestId"));
    if (!r || r.data.customerId !== actor.id) throw notFound("Quote request");
    if (requestStatus(r.data, new Date().toISOString()) !== "OPEN") throw conflict("This request is no longer open.");
    const { reason } = parse(z.object({ reason: z.string().trim().max(300) }), req.body ?? {});
    const now = new Date().toISOString();
    const closed: QuoteRequest = { ...r.data, status: "CLOSED", closedReason: reason || "Closed by the customer" };
    const quotes = await findEvery(deps.quotes, { requestId: r.id, status: "SUBMITTED" });
    await saveTogether([deps.quoteRequests.change(r.id, closed, r.version), ...quotes.map((q) => deps.quotes.change(q.id, { ...q.data, status: "DECLINED", decidedAt: now }, q.version))]);
    auditDetail(res, { action: "Quote request closed by the customer", entityType: "quote-request", entityId: r.id });
    res.json(await customerRequestView(closed));
  });

  router.get("/v1/me/projects", customer, async (_req, res) => {
    const actor = res.locals.actor as Actor;
    res.json((await findEvery(deps.vendorProjects, { customerId: actor.id })).map((p) => p.data).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  });

  router.get("/v1/projects/:projectId", customer, async (req, res) => {
    const { stored } = await projectFor(res.locals.actor as Actor, param(req, "projectId"));
    res.json(stored.data);
  });

  router.post("/v1/projects/:projectId/actions", customer, async (req, res) => {
    res.json(await runAction(res, res.locals.actor as Actor, param(req, "projectId"), parse(actionSchema, req.body)));
  });

  /* ---------- staff ---------- */

  router.get("/v1/admin/vendors", requirePermission("vendors.view"), async (req, res) => {
    const page = pageParams(req);
    const rows = await deps.vendors.find({}, page);
    setNextCursor(res, rows, page);
    res.json(await Promise.all(rows.map((v) => vendorWithStates(v.data))));
  });

  router.get("/v1/admin/vendors/:vendorId", requirePermission("vendors.view"), async (req, res) => {
    const v = await deps.vendors.get(param(req, "vendorId"));
    if (!v) throw notFound("Vendor");
    const projects = (await findEvery(deps.vendorProjects, { vendorId: v.id })).map((p) => p.data);
    res.json({ ...(await vendorWithStates(v.data)), version: v.version, projects: projects.map((p) => ({ id: p.id, title: p.title, status: p.status, contractInr: p.contractInr, createdAt: p.createdAt })) });
  });

  router.post("/v1/admin/vendors/:vendorId/decisions", requirePermission("vendors.verify"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const v = await deps.vendors.get(param(req, "vendorId"));
    if (!v) throw notFound("Vendor");
    const decision = parse(decisionSchema, req.body);
    const problem = vendorDecisionProblem(v.data, decision, todayInIndia());
    if (problem) throw new ProblemError(422, "vendor-decision-refused", "That cannot be recorded", problem);
    const next = applyVendorDecision(v.data, decision, actor.name, new Date().toISOString());
    await deps.vendors.save(v.id, next, v.version, [newEvent("VendorChecked", "partners", v.id, { vendorId: v.id, decision: decision.type }, res.locals.correlationId)]);
    auditDetail(res, { action: `Vendor ${decision.type.toLowerCase().replace(/_/g, " ")}`, entityType: "vendor", entityId: v.id, after: decision });
    res.json(await vendorWithStates(next));
  });

  router.get("/v1/admin/quote-requests", requirePermission("quotes.manage"), async (req, res) => {
    const page = pageParams(req);
    const rows = await deps.quoteRequests.find({}, page);
    setNextCursor(res, rows, page);
    const now = new Date().toISOString();
    res.json(rows.map((r) => ({ ...r.data, status: requestStatus(r.data, now) })));
  });

  /** Staff start a request for a customer who asked by phone or chat; the customer's consent is recorded by staff. */
  router.post("/v1/admin/properties/:propertyId/quote-requests", requirePermission("quotes.manage"), async (req, res) => {
    const property = await deps.properties.get(param(req, "propertyId"));
    if (!property) throw notFound("Property");
    const request = await createRequest(res, property.data, parse(requestSchema, req.body), "staff");
    res.status(201).json(await customerRequestView(request));
  });

  router.get("/v1/admin/vendor-projects", requirePermission("vendors.view", "vendor_projects.resolve"), async (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const page = pageParams(req);
    const rows = await deps.vendorProjects.find(status ? { status } : {}, page);
    setNextCursor(res, rows, page);
    res.json(rows.map((p) => p.data));
  });

  router.post("/v1/admin/vendor-projects/:projectId/actions", requirePermission("vendor_projects.resolve"), async (req, res) => {
    res.json(await runAction(res, res.locals.actor as Actor, param(req, "projectId"), parse(actionSchema, req.body)));
  });

  return router;
}
