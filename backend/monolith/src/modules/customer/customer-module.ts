import { closePaymentLink } from "../payments/payments-module.ts";
import { randomInt } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { OpsJob } from "../../domain/operations.ts";
import type { InspectionJob } from "../../domain/inspection.ts";
import type { PropertyWorkspace } from "../../domain/property.ts";
import { publishWorkspace } from "../../domain/publish.ts";
import { actorCan, param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import { findEvery, saveTogether, type AggregateStore } from "../../platform/store.ts";
import type { EvidenceRecord } from "../evidence/evidence-module.ts";
import type { ApiDraft } from "../../domain/inspection-sync.ts";
import type { PropertyRecord } from "../property/property-module.ts";
import type { ReportRecord } from "../reports/reports-module.ts";
import type { PaymentGateway } from "../../platform/integrations.ts";
import { defaultSettings, type PlatformSettings } from "../../domain/settings.ts";
import { quote, type Quote } from "../../domain/pricing.ts";
import { missingDocuments, type StoredDocument } from "../../domain/documents.ts";
import { cityServed } from "../../domain/site.ts";
import { requireFeature } from "../../http/features.ts";

/**
 * Customer side (SSOT 33, 84): my properties, booking an inspection, and the delivered report.
 * Customers see only properties they created. Staff who can view jobs see all. The sample property is public.
 */

type Deps = {
  properties: AggregateStore<PropertyRecord>;
  workspaces: AggregateStore<PropertyWorkspace>;
  jobs: AggregateStore<OpsJob>;
  /** One record per property and per limited offer, saved with each booking so that two at once cannot both go through. */
  slots: AggregateStore<BookingSlot>;
  documents: AggregateStore<StoredDocument>;
  payments: PaymentGateway;
  customerAppUrl: string;
  /** Current platform settings (products, prices, offers, cities, switches); falls back to the defaults. */
  settings?: () => Promise<PlatformSettings>;
  /** Terms and privacy notice acceptance (SSOT 59). Without it, bookings need no acceptance (tests, older setups). */
  consent?: { required(customerId: string): Promise<boolean>; accept(customerId: string, source: "intake" | "account"): Promise<unknown> };
};

export type BookingSlot = { jobId: string; at: string };

const OPEN: OpsJob["status"][] = ["REQUESTED", "SCHEDULED", "IN_PROGRESS", "SUBMITTED", "QA_REVIEW", "APPROVED"];

const bookingSchema = z.object({
  product: z.string().trim().min(1).max(60),
  /** A coupon code, if the customer has one. An offer without a code applies by itself. */
  coupon: z.string().trim().max(20).optional(),
  notes: z.string().trim().max(1000).default(""),
  accessContact: z.string().trim().max(200).default(""),
  preferredDates: z.array(z.string().date()).max(3).default([]),
  /** Optional Indian mobile number; WhatsApp only with explicit opt-in. */
  phone: z.string().trim().regex(/^(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/, "Enter a 10-digit Indian mobile number").optional(),
  whatsappOptIn: z.boolean().default(false),
  /** The customer ticked "I accept the terms and privacy notice" (needed when the current versions are not yet accepted). */
  acceptPolicies: z.boolean().default(false),
});

function e164(phone: string | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, "");
  return `+91${digits.slice(-10)}`;
}

function notServed(city: string, cities: string[]): ProblemError {
  return new ProblemError(422, "city-not-served", "We do not inspect in this city yet", `We do not inspect in ${city.trim()} yet. We currently serve ${cities.join(", ")}.`);
}

export function canSeeProperty(actor: Actor, property: PropertyRecord | null, workspace: PropertyWorkspace | null): boolean {
  if (workspace?.isSample) return true;
  if (actorCan(actor, "jobs.view")) return true;
  return property !== null && property.createdBy === actor.id;
}

async function newJobId(jobs: AggregateStore<OpsJob>): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const id = `JOB-${randomInt(10_000, 1_000_000)}`;
    if (!(await jobs.get(id))) return id;
  }
  throw new Error("Could not allocate a job id");
}

export function customerRouter(deps: Deps) {
  const router = Router();
  const settings = async () => (deps.settings ? deps.settings() : defaultSettings());

  /** Each offer's bookings so far (cancelled ones do not count), for limits on uses. */
  async function priceFor(current: PlatformSettings, product: string, city: string, coupon: string | null): Promise<Quote | { problem: string }> {
    const uses: Record<string, number> = {};
    await Promise.all(
      current.offers.map(async (o) => {
        const [all, cancelled] = await Promise.all([deps.jobs.count({ offer: { id: o.id } }), deps.jobs.count({ offer: { id: o.id }, status: "CANCELLED" })]);
        uses[o.id] = all - cancelled;
      }),
    );
    return quote({ products: current.products, offers: current.offers, uses, product, city, coupon, at: new Date().toISOString() });
  }
  const onlinePayments = deps.payments.provider !== "none";

  /** What the customer sees about a job: status and payment, not internal notes, QA or audit. */
  /** A booking as its customer sees it; `online` is whether online payment is configured and switched on. */
  const customerJob = (j: OpsJob, online: boolean) => ({
    id: j.id, product: j.product, priceInr: j.priceInr, listPriceInr: j.listPriceInr ?? j.priceInr, discountInr: j.discountInr ?? 0, offer: j.offer?.label ?? null,
    status: j.status, payment: j.payment, requestedAt: j.requestedAt, scheduledAt: j.scheduledAt,
    payOnline: online && j.payment === "PENDING" && j.status !== "CANCELLED",
  });
  const payOnline = async () => onlinePayments && (await settings()).features.onlinePayments;

  /** Online payment link (Razorpay) for the customer's own unpaid job. Reuses an unexpired link. */
  router.post("/v1/me/jobs/:jobId/payment-link", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const jobId = param(req, "jobId");
    const stored = await deps.jobs.get(jobId);
    if (!stored || stored.data.customerId !== actor.id) throw notFound(`Job ${jobId}`);
    const job = stored.data;
    if (job.payment !== "PENDING" || job.status === "CANCELLED") throw conflict("This job has nothing to pay.");
    await requireFeature(async () => (await settings()).features, "onlinePayments");
    const link = job.paymentLink;
    if (link && (!link.expiresAt || Date.parse(link.expiresAt) - Date.now() > 10 * 60 * 1000)) {
      res.json({ url: link.url });
      return;
    }
    const created = await deps.payments.createPaymentLink({
      jobId,
      amountInr: job.priceInr,
      description: `${job.product} — ${job.propertyTitle}, ${job.city} (${jobId})`,
      customer: { name: job.customerName, email: job.customerEmail ?? actor.email ?? null },
      callbackUrl: `${deps.customerAppUrl}/account?payment=${encodeURIComponent(jobId)}`,
    });
    try {
      await deps.jobs.save(jobId, { ...job, paymentLink: created }, stored.version);
    } catch (error) {
      await closePaymentLink(deps.payments, { ...job, paymentLink: created }); // nobody would know this one
      throw error;
    }
    await closePaymentLink(deps.payments, job); // the one it replaces
    auditDetail(res, { action: "Payment link created", entityType: "job", entityId: jobId, after: { provider: deps.payments.provider, linkId: created.id } });
    res.status(201).json({ url: created.url });
  });

  router.get("/v1/me/properties", requireRole("customer"), async (_req, res) => {
    const actor = res.locals.actor as Actor;
    // Only this customer's rows: properties they added and their bookings; then one query for all their reports and one for all their documents.
    const [properties, jobs, online] = await Promise.all([deps.properties.find({ createdBy: actor.id, mergedInto: null }), deps.jobs.find({ customerId: actor.id }), payOnline()]);
    const mine = properties.map((p) => p.data);
    const ids = mine.map((p) => p.id);
    const [withReport, documents] = await Promise.all([deps.workspaces.existing(ids), deps.documents.findIn("propertyId", ids).catch(() => null)]);
    res.json(
      mine
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => ({
          id: p.id, title: p.title, location: p.location, type: p.type, createdAt: p.createdAt,
          reportAvailable: withReport.has(p.id),
          // Left out, not guessed, when the documents cannot be read just now.
          ...(documents ? { missingDocuments: missingDocuments(documents.map((d) => d.data).filter((d) => d.propertyId === p.id)) } : {}),
          jobs: jobs.map((j) => j.data).filter((j) => j.propertyId === p.id).map((j) => customerJob(j, online)),
        })),
    );
  });

  router.get("/v1/properties/:propertyId", async (req, res) => {
    const id = param(req, "propertyId");
    const [property, workspace, jobs, online] = await Promise.all([deps.properties.get(id), deps.workspaces.get(id), deps.jobs.find({ propertyId: id }), payOnline()]);
    if (!property || !canSeeProperty(res.locals.actor as Actor, property.data, workspace?.data ?? null)) throw notFound(`Property ${id}`);
    const { createdBy: _c, consentAcceptedAt: _a, ...visible } = property.data;
    res.json({ ...visible, reportAvailable: workspace !== null, jobs: jobs.map((j) => j.data).filter((j) => j.propertyId === id).map((j) => customerJob(j, online)) });
  });

  /** The price this customer would pay for a product at this property, with any offer or coupon (dynamic pricing). */
  router.get("/v1/properties/:propertyId/quote", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const id = param(req, "propertyId");
    const property = await deps.properties.get(id);
    if (!property || property.data.createdBy !== actor.id) throw notFound(`Property ${id}`);
    const product = typeof req.query.product === "string" ? req.query.product.slice(0, 60) : "";
    const coupon = typeof req.query.coupon === "string" && req.query.coupon.trim() ? req.query.coupon.slice(0, 20) : null;
    const current = await settings();
    const price = await priceFor(current, product, property.data.location, coupon);
    if ("problem" in price) throw new ProblemError(422, "product-unavailable", "This product is not available right now", price.problem);
    res.json({ ...price, cityServed: cityServed(current.cities, property.data.location), bookingsOpen: current.features.bookings });
  });

  /** Book an inspection. Payment is recorded by operations until a payment gateway is chosen. */
  router.post("/v1/properties/:propertyId/inspection-requests", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const id = param(req, "propertyId");
    const property = await deps.properties.get(id);
    if (!property || property.data.createdBy !== actor.id) throw notFound(`Property ${id}`);
    const body = parse(bookingSchema, req.body);
    const current = await settings();
    await requireFeature(async () => current.features, "bookings");
    if (!cityServed(current.cities, property.data.location)) throw notServed(property.data.location, current.cities);
    if (deps.consent && (await deps.consent.required(actor.id))) {
      if (!body.acceptPolicies) throw new ProblemError(422, "policies-not-accepted", "Accept the terms and privacy notice", "Please accept the current terms and privacy notice to book an inspection.");
      await deps.consent.accept(actor.id, "account");
    }
    /** Null when another booking got in between; then everything is looked at again. */
    const attempt = async () => {
      // Read before anything is counted. If another booking of this home, or with this offer, is saved meanwhile, the save
      // below is refused and everything is looked at again.
      const limited = current.offers.filter((o) => o.maxUses !== null).map((o) => `offer:${o.id}`), home = `property:${id}`;
      const slots = new Map((await deps.slots.getMany([home, ...limited])).map((s) => [s.id, s.version]));
      const open = (await deps.jobs.find({ propertyId: id })).find((j) => OPEN.includes(j.data.status));
      if (open) throw conflict(`An inspection is already in progress for this property (${open.id}).`);
      const price = await priceFor(current, body.product, property.data.location, body.coupon ?? null);
      if ("problem" in price) throw new ProblemError(422, "product-unavailable", "This product is not available right now", price.problem);
      if (price.couponProblem) throw new ProblemError(422, "coupon-not-applied", "The code was not applied", `${price.couponProblem} Remove it to book at ₹${price.priceInr.toLocaleString("en-IN")}.`);
      const now = new Date().toISOString();
      const jobId = await newJobId(deps.jobs);
      const dates = body.preferredDates ?? [];
      const notes = [body.notes ?? "", dates.length ? `Preferred dates: ${dates.join(", ")}` : ""].filter(Boolean).join("\n");
      const job: OpsJob = {
        id: jobId,
        propertyId: id,
        propertyTitle: property.data.title,
        city: property.data.location,
        customerName: actor.name,
        customerId: actor.id,
        customerEmail: actor.email ?? null,
        customerPhone: e164(body.phone),
        whatsappOptIn: Boolean(body.phone) && body.whatsappOptIn === true,
        accessContact: body.accessContact ?? "",
        product: price.product,
        priceInr: price.priceInr,
        listPriceInr: price.listPriceInr,
        discountInr: price.discountInr,
        offer: price.offer,
        payment: "PENDING",
        status: "REQUESTED",
        requestedAt: now,
        scheduledAt: null,
        inspectorId: null,
        customerNotes: notes,
        internalNotes: "",
        qa: [],
        audit: [{ at: now, actor: "Customer", action: `${price.product} requested` }],
      };
      const offerSlot = price.offer ? `offer:${price.offer.id}` : null;
      try {
        await saveTogether([
          deps.jobs.change(jobId, job, 0, [newEvent("InspectionRequested", "operations", jobId, { jobId, propertyId: id, product: price.product }, res.locals.correlationId)]),
          ...[home, ...(offerSlot && limited.includes(offerSlot) ? [offerSlot] : [])].map((slot) => deps.slots.change(slot, { jobId, at: now }, slots.get(slot) ?? 0)),
        ]);
        return { job, price };
      } catch (error) {
        if (error instanceof ProblemError && error.status === 409) return null;
        throw error;
      }
    };
    let booked = await attempt();
    for (let again = 0; !booked && again < 5; again++) booked = await attempt();
    if (!booked) throw conflict("Many people are booking right now. Try again in a moment.");
    const { job, price } = booked, jobId = job.id;
    auditDetail(res, { action: "Inspection requested", entityType: "job", entityId: jobId,
      after: { propertyId: id, product: price.product, priceInr: price.priceInr, listPriceInr: price.listPriceInr, offer: price.offer?.code ?? price.offer?.label ?? null } });
    res.status(201).json(customerJob(job, await payOnline()));
  });

  return router;
}

/** When a job is scheduled, the assigned inspector needs the job in the inspector app. */
export async function upsertInspectionJob(
  stores: { inspectionJobs: AggregateStore<InspectionJob>; properties: AggregateStore<PropertyRecord> },
  job: OpsJob,
  checklistId = "RES-V0",
): Promise<void> {
  if (!job.scheduledAt) return;
  const existing = await stores.inspectionJobs.get(job.id);
  if (existing) {
    await stores.inspectionJobs.save(job.id, { ...existing.data, scheduledAt: job.scheduledAt }, existing.version);
    return;
  }
  const property = await stores.properties.get(job.propertyId);
  const address = property ? (property.data.sourceMode === "address" ? property.data.source : `${property.data.location} — listing: ${property.data.source}`) : job.city;
  await stores.inspectionJobs.save(job.id, {
    id: job.id,
    propertyId: job.propertyId,
    propertyTitle: job.propertyTitle,
    address,
    scheduledAt: job.scheduledAt,
    accessContact: job.accessContact || "Operations will share access details",
    customerNotes: job.customerNotes,
    // Pinned at scheduling: the inspector works (and QA reviews) against this exact checklist version.
    checklistId,
  }, 0);
}

/**
 * Builds the customer's workspace from the approved report before the job is marked delivered, so a delivery
 * never happens without a report to show. Returns null for jobs on the sample property (left untouched).
 */
export async function prepareDelivery(
  stores: { reports: AggregateStore<ReportRecord>; properties: AggregateStore<PropertyRecord>; workspaces: AggregateStore<PropertyWorkspace>; evidence: AggregateStore<EvidenceRecord>; drafts: AggregateStore<ApiDraft> },
  job: OpsJob,
): Promise<null | (() => Promise<void>)> {
  const existing = await stores.workspaces.get(job.propertyId);
  if (existing?.data.isSample) return null;
  const [report, property] = await Promise.all([stores.reports.get(job.id), stores.properties.get(job.propertyId)]);
  if (!report) throw new ProblemError(422, "no-report", "No approved report to deliver", "Write and approve the report first.");
  if (!property) throw new ProblemError(422, "no-property", "The property record is missing");
  if (report.data.correctionWaiting) throw new ProblemError(422, "correction-waiting", "A mistake was reported in this report", "QA decides on it and finishes the correction first.");
  const workspace = await buildWorkspace(stores, job, report.data);
  return async () => {
    await stores.workspaces.save(job.propertyId, workspace, existing?.version ?? 0, [
      newEvent("WorkspacePublished", "reports", job.propertyId, { propertyId: job.propertyId, jobId: job.id, reportVersion: report.data.current.version }, null),
    ]);
  };
}

/** What the customer sees of a job: its approved report with the evidence behind it. */
export async function buildWorkspace(stores: { properties: AggregateStore<PropertyRecord>; evidence: AggregateStore<EvidenceRecord>; drafts: AggregateStore<ApiDraft> }, job: OpsJob, report: ReportRecord): Promise<PropertyWorkspace> {
  const property = await stores.properties.get(job.propertyId);
  if (!property) throw new ProblemError(422, "no-property", "The property record is missing");
  // Corrected after delivery: the report keeps its date of issue. Corrected before it: the customer never saw the other one.
  const delivered = job.audit.findLast((a) => a.action === "Report delivered to customer")?.at;
  const corrections = delivered ? (report.corrected ?? []).filter((c) => c.at > delivered).map(({ at, version, text }) => ({ at, version, text })) : [];
  // In the order the photos arrived; the store gives them by id, which is random.
  // Only what the submitted inspection lists: a photo the inspector removed may show a person or a private paper.
  const inspection = await stores.drafts.get(job.id), listed = inspection ? new Set(Object.values(inspection.data.results).flatMap((r) => r.photoEvidenceIds)) : null;
  const evidence = (await findEvery(stores.evidence, { jobId: job.id, status: "STORED" })).map((e) => e.data).filter((e) => !listed || listed.has(e.id)).sort((a, b) => (a.storedAt ?? "").localeCompare(b.storedAt ?? "") || a.id.localeCompare(b.id));
  return publishWorkspace({
    draft: report.current,
    property: { id: property.data.id, title: property.data.title, location: property.data.location, type: property.data.type },
    evidence: evidence.map((e) => ({ id: e.id, checklistItemId: e.checklistItemId, fileName: e.fileName, capturedAt: e.storedAt ?? e.createdAt, capturedBy: e.createdBy, contentType: e.contentType })),
    deliveredAt: delivered ?? new Date().toISOString(),
    inspectorLabel: job.inspectorId ?? "Inspector",
    corrections,
  });
}
