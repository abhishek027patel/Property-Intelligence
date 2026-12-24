import { randomInt } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { PropertySummary, PropertyWorkspace } from "../../domain/property.ts";
import { param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { canSeeProperty } from "../customer/customer-module.ts";
import { missingDocuments, type StoredDocument } from "../../domain/documents.ts";
import { toPropertyDocument } from "../documents/documents-module.ts";
import { ProblemError, notFound } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";
import { reportDocument } from "../../domain/report-document.ts";
import { renderReportPdf } from "../../platform/pdf.ts";
import { mergePassport, type PassportEntry } from "../../domain/passport-entries.ts";
import { decide, withDecision } from "../../domain/decision.ts";
import { withCorrections, type PassportCorrection } from "../../domain/passport-sharing.ts";
import { storedInputs, todayInIndia, type StoredDecisionInputs } from "../decision/decision-module.ts";
import { INTAKE_INTENTS, INTAKE_PROPERTY_TYPES } from "../../domain/intake.ts";

/** Property context (SSOT A.8): canonical Property ID and intake. Workspace is a read model (A.36). */

export type PropertyRecord = PropertySummary & {
  source: string;
  sourceMode: "url" | "address" | "id";
  intent: string;
  bedrooms: string | null;
  area: string | null;
  createdBy: string;
  createdAt: string;
  consentAcceptedAt: string;
  /** Set when staff merged this duplicate into another record. */
  mergedInto?: string | null;
};

export const intakeSchema = z.object({
  sourceMode: z.enum(["url", "address", "id"]),
  source: z.string().trim().min(3).max(500),
  // "Plot" is accepted from older clients.
  propertyType: z.enum([...INTAKE_PROPERTY_TYPES, "Plot"]),
  intent: z.enum(INTAKE_INTENTS),
  city: z.string().trim().min(2).max(80).optional(),
  bedrooms: z.string().trim().max(10).optional(),
  area: z.string().trim().max(40).optional(),
  consent: z.object({ authorisedToShare: z.literal(true), acceptedAt: z.string().datetime({ offset: true }) }),
});

const CITY_CODES: Record<string, string> = { indore: "IND", pune: "PUN", bengaluru: "BLR", bangalore: "BLR", mumbai: "MUM", delhi: "DEL", hyderabad: "HYD", chennai: "CHE" };

export function newPropertyId(city: string | undefined, now = new Date()): string {
  const code = (city && CITY_CODES[city.toLowerCase()]) ?? "IND";
  return `PI-${code}-${now.getUTCFullYear()}-${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;
}

type LiveDeps = { documents?: AggregateStore<StoredDocument>; passportEntries?: AggregateStore<PassportEntry>; decisionInputs?: AggregateStore<StoredDecisionInputs>; passportCorrections?: AggregateStore<PassportCorrection> };

/**
 * A delivered report as it stands now: documents keep moving after delivery (uploads, professional review), owner
 * entries join the Passport (shown as owner reported until staff check them, SSOT 12), and the owner's purchase
 * figures fill the cost of ownership and negotiation views (decision engine, SSOT 15-16) — for the owner only: staff
 * opening the report do not see the buyer's price, loan or comparables.
 */
export async function currentWorkspace(deps: LiveDeps, w: PropertyWorkspace, opts: { ownerView: boolean }): Promise<PropertyWorkspace> {
  if (w.isSample || !deps.documents) return w;
  const id = w.property.id;
  const docs = (await deps.documents.find({ propertyId: id, stored: true })).map((d) => d.data);
  const entries = deps.passportEntries ? (await deps.passportEntries.find({ propertyId: id })).map((e) => e.data) : [];
  // Accepted corrections are shown with their record (SSOT 130.11), never as a silent rewrite.
  const corrections = deps.passportCorrections ? (await deps.passportCorrections.find({ propertyId: id, status: "ACCEPTED" })).map((c) => c.data) : [];
  const base: PropertyWorkspace = {
    ...w,
    report: { ...w.report, documentCount: docs.length },
    records: { ...w.records, documents: docs.map(toPropertyDocument), missingDocuments: missingDocuments(docs), passport: withCorrections(mergePassport(w.records.passport, entries), corrections) },
  };
  const inputs = opts.ownerView ? await storedInputs(deps.decisionInputs, id) : null;
  if (!inputs) return base;
  return { ...base, records: { ...base.records, costs: withDecision(base.records.costs, decide(base, inputs, todayInIndia(), new Date().toISOString())) } };
}

export function propertyRouter(deps: {
  properties: AggregateStore<PropertyRecord>;
  workspaces: AggregateStore<PropertyWorkspace>;
  documents?: AggregateStore<StoredDocument>;
  passportEntries?: AggregateStore<PassportEntry>;
  decisionInputs?: AggregateStore<StoredDecisionInputs>;
  passportCorrections?: AggregateStore<PassportCorrection>;
}) {
  const router = Router();

  router.post("/v1/properties", requireRole("customer", "operations", "platform_admin"), async (req, res) => {
    const body = parse(intakeSchema, req.body);
    const { id: actor, roles } = res.locals.actor as Actor;
    // Several buyers often look at the same home. Each gets their own record and report (decided 24 Dec 2026) and never
    // learns of the other; staff see the likeness as a possible duplicate. Only one's own second entry is refused.
    const same = (await deps.properties.findText("source", body.source)).filter((p) => !p.data.mergedInto);
    const existing = roles.includes("customer") ? same.find((p) => p.data.createdBy === actor) : same[0];
    if (existing) {
      throw new ProblemError(409, "possible-duplicate", "This property is already there", roles.includes("customer") ? `You already added this property (${existing.id}). You will find it under your properties.` : `A property with the same source exists: ${existing.id}.`);
    }
    const id = newPropertyId(body.city);
    const record: PropertyRecord = {
      id,
      title: body.bedrooms ? `${body.bedrooms} BHK ${body.propertyType}` : body.propertyType,
      location: body.city ?? "Location to confirm",
      type: body.propertyType === "Plot / land" ? "Plot" : body.propertyType,
      source: body.source,
      sourceMode: body.sourceMode,
      intent: body.intent,
      bedrooms: body.bedrooms ?? null,
      area: body.area ?? null,
      createdBy: actor,
      createdAt: new Date().toISOString(),
      consentAcceptedAt: body.consent.acceptedAt,
    };
    await deps.properties.save(id, record, 0, [
      newEvent("PropertyCreated", "property", id, { propertyId: id, type: record.type, intent: record.intent }, res.locals.correlationId),
    ]);
    const summary: PropertySummary = { id, title: record.title, location: record.location, type: record.type };
    auditDetail(res, { action: "Property added", entityType: "property", entityId: id });
    res.status(201).location(`/v1/properties/${id}/workspace`).json(summary);
  });

  router.get("/v1/properties/:propertyId/workspace", async (req, res) => {
    const id = param(req, "propertyId");
    const [workspace, property] = await Promise.all([deps.workspaces.get(id), deps.properties.get(id)]);
    // Customers see only their own properties' reports; the sample property is public (SSOT 33, 57).
    if (!workspace || !canSeeProperty(res.locals.actor as Actor, property?.data ?? null, workspace.data)) throw notFound(`Report for ${id}`);
    if (workspace.data.isSample || !deps.documents) {
      res.json(workspace.data);
      return;
    }
    const actor = res.locals.actor as Actor;
    const live = await currentWorkspace(deps, workspace.data, { ownerView: property?.data.createdBy === actor.id });
    if (live.records.costs !== workspace.data.records.costs) res.setHeader("cache-control", "private, no-store");
    res.json(live);
  });

  /** The published report as a PDF (same access as the workspace). Built on request from the current report. */
  router.get("/v1/properties/:propertyId/report.pdf", async (req, res) => {
    const id = param(req, "propertyId");
    const [workspace, property] = await Promise.all([deps.workspaces.get(id), deps.properties.get(id)]);
    if (!workspace || !canSeeProperty(res.locals.actor as Actor, property?.data ?? null, workspace.data)) throw notFound(`Report for ${id}`);
    const doc = reportDocument(workspace.data, new Date().toISOString());
    const pdf = renderReportPdf(doc);
    res.setHeader("content-type", "application/pdf");
    res.setHeader("content-disposition", `attachment; filename="${doc.fileName}"`);
    res.setHeader("cache-control", "private, no-store");
    res.send(pdf);
  });

  return router;
}
