import { randomInt } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { PRODUCTS, type OpsJob } from "../../domain/operations.ts";
import type { InspectionJob } from "../../domain/inspection.ts";
import type { PropertyWorkspace } from "../../domain/property.ts";
import { publishWorkspace } from "../../domain/publish.ts";
import { actorCan, param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";
import type { EvidenceRecord } from "../evidence/evidence-module.ts";
import type { PropertyRecord } from "../property/property-module.ts";
import type { ReportRecord } from "../reports/reports-module.ts";
import type { PaymentGateway } from "../../platform/integrations.ts";
import type { ProductSetting } from "../../domain/settings.ts";

/**
 * Customer side (SSOT 33, 84): my properties, booking an inspection, and the delivered report.
 * Customers see only properties they created. Staff who can view jobs see all. The sample property is public.
 */

type Deps = {
  properties: AggregateStore<PropertyRecord>;
  workspaces: AggregateStore<PropertyWorkspace>;
  jobs: AggregateStore<OpsJob>;
  payments: PaymentGateway;
  customerAppUrl: string;
  /** Current product prices from Settings (W3); falls back to the defaults. */
  prices?: () => Promise<ProductSetting[]>;
  /** Terms and privacy notice acceptance (SSOT 59). Without it, bookings need no acceptance (tests, older setups). */
  consent?: { required(customerId: string): Promise<boolean>; accept(customerId: string, source: "intake" | "account"): Promise<unknown> };
};

const OPEN: OpsJob["status"][] = ["REQUESTED", "SCHEDULED", "IN_PROGRESS", "SUBMITTED", "QA_REVIEW", "APPROVED"];

const bookingSchema = z.object({
  product: z.enum(["Inspection + Report", "Digital Review"]),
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
  const onlinePayments = deps.payments.provider !== "none";

  /** What the customer sees about a job: status and payment, not internal notes, QA or audit. */
  const customerJob = (j: OpsJob) => ({
    id: j.id, product: j.product, priceInr: j.priceInr, status: j.status, payment: j.payment, requestedAt: j.requestedAt, scheduledAt: j.scheduledAt,
    payOnline: onlinePayments && j.payment === "PENDING" && j.status !== "CANCELLED",
  });

  /** Online payment link (Razorpay) for the customer's own unpaid job. Reuses an unexpired link. */
  router.post("/v1/me/jobs/:jobId/payment-link", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const jobId = param(req, "jobId");
    const stored = await deps.jobs.get(jobId);
    if (!stored || stored.data.customerId !== actor.id) throw notFound(`Job ${jobId}`);
    const job = stored.data;
    if (job.payment !== "PENDING" || job.status === "CANCELLED") throw conflict("This job has nothing to pay.");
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
    await deps.jobs.save(jobId, { ...job, paymentLink: created }, stored.version);
    auditDetail(res, { action: "Payment link created", entityType: "job", entityId: jobId, after: { provider: deps.payments.provider, linkId: created.id } });
    res.status(201).json({ url: created.url });
  });

  router.get("/v1/me/properties", requireRole("customer"), async (_req, res) => {
    const actor = res.locals.actor as Actor;
    const [properties, jobs, workspaces] = await Promise.all([deps.properties.list(), deps.jobs.list(), deps.workspaces.list()]);
    const mine = properties.map((p) => p.data).filter((p) => p.createdBy === actor.id && !p.mergedInto);
    res.json(
      mine
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => ({
          id: p.id, title: p.title, location: p.location, type: p.type, createdAt: p.createdAt,
          reportAvailable: workspaces.some((w) => w.id === p.id),
          jobs: jobs.map((j) => j.data).filter((j) => j.propertyId === p.id).map(customerJob),
        })),
    );
  });

  router.get("/v1/properties/:propertyId", async (req, res) => {
    const id = param(req, "propertyId");
    const [property, workspace, jobs] = await Promise.all([deps.properties.get(id), deps.workspaces.get(id), deps.jobs.list()]);
    if (!property || !canSeeProperty(res.locals.actor as Actor, property.data, workspace?.data ?? null)) throw notFound(`Property ${id}`);
    const { createdBy: _c, consentAcceptedAt: _a, ...visible } = property.data;
    res.json({ ...visible, reportAvailable: workspace !== null, jobs: jobs.map((j) => j.data).filter((j) => j.propertyId === id).map(customerJob) });
  });

  /** Book an inspection. Payment is recorded by operations until a payment gateway is chosen. */
  router.post("/v1/properties/:propertyId/inspection-requests", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const id = param(req, "propertyId");
    const property = await deps.properties.get(id);
    if (!property || property.data.createdBy !== actor.id) throw notFound(`Property ${id}`);
    const body = parse(bookingSchema, req.body);
    if (deps.consent && (await deps.consent.required(actor.id))) {
      if (!body.acceptPolicies) throw new ProblemError(422, "policies-not-accepted", "Accept the terms and privacy notice", "Please accept the current terms and privacy notice to book an inspection.");
      await deps.consent.accept(actor.id, "account");
    }
    const open = (await deps.jobs.list()).find((j) => j.data.propertyId === id && OPEN.includes(j.data.status));
    if (open) throw conflict(`An inspection is already in progress for this property (${open.id}).`);
    const fallback = PRODUCTS[body.product];
    const product = deps.prices ? (await deps.prices()).find((p) => p.name === body.product) : fallback ? { priceInr: fallback.priceInr, available: true } : undefined;
    if (!product || !product.available) throw new ProblemError(422, "product-unavailable", "This product is not available right now");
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
      product: body.product,
      priceInr: product.priceInr,
      payment: "PENDING",
      status: "REQUESTED",
      requestedAt: now,
      scheduledAt: null,
      inspectorId: null,
      customerNotes: notes,
      internalNotes: "",
      qa: [],
      audit: [{ at: now, actor: "Customer", action: `${body.product} requested` }],
    };
    await deps.jobs.save(jobId, job, 0, [newEvent("InspectionRequested", "operations", jobId, { jobId, propertyId: id, product: body.product }, res.locals.correlationId)]);
    auditDetail(res, { action: "Inspection requested", entityType: "job", entityId: jobId, after: { propertyId: id, product: body.product } });
    res.status(201).json(customerJob(job));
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
  stores: { reports: AggregateStore<ReportRecord>; properties: AggregateStore<PropertyRecord>; workspaces: AggregateStore<PropertyWorkspace>; evidence: AggregateStore<EvidenceRecord> },
  job: OpsJob,
): Promise<null | (() => Promise<void>)> {
  const existing = await stores.workspaces.get(job.propertyId);
  if (existing?.data.isSample) return null;
  const [report, property] = await Promise.all([stores.reports.get(job.id), stores.properties.get(job.propertyId)]);
  if (!report) throw new ProblemError(422, "no-report", "No approved report to deliver", "Write and approve the report first.");
  if (!property) throw new ProblemError(422, "no-property", "The property record is missing");
  const evidence = (await stores.evidence.list()).map((e) => e.data).filter((e) => e.jobId === job.id && e.status === "STORED");
  const workspace = publishWorkspace({
    draft: report.data.current,
    property: { id: property.data.id, title: property.data.title, location: property.data.location, type: property.data.type },
    evidence: evidence.map((e) => ({ id: e.id, checklistItemId: e.checklistItemId, fileName: e.fileName, capturedAt: e.storedAt ?? e.createdAt, capturedBy: e.createdBy })),
    deliveredAt: new Date().toISOString(),
    inspectorLabel: job.inspectorId ?? "Inspector",
  });
  return async () => {
    await stores.workspaces.save(job.propertyId, workspace, existing?.version ?? 0, [
      newEvent("WorkspacePublished", "reports", job.propertyId, { propertyId: job.propertyId, jobId: job.id, reportVersion: report.data.current.version }, null),
    ]);
  };
}
