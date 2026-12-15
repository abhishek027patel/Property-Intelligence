import { randomInt } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { PropertySummary, PropertyWorkspace } from "../../domain/property.ts";
import { param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { canSeeProperty } from "../customer/customer-module.ts";
import { missingDocuments, type StoredDocument } from "../../domain/documents.ts";
import { toPropertyDocument } from "../documents/documents-module.ts";
import { ProblemError, notFound } from "../../http/problem.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";
import { reportDocument } from "../../domain/report-document.ts";
import { renderReportPdf } from "../../platform/pdf.ts";
import { mergePassport, type PassportEntry } from "../../domain/passport-entries.ts";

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
  propertyType: z.enum(["Apartment", "Independent home", "Villa", "Plot / land", "Plot"]),
  intent: z.enum(["Considering purchase", "Already own it", "Preparing to sell", "Advising a client"]),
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

export function propertyRouter(deps: {
  properties: AggregateStore<PropertyRecord>;
  workspaces: AggregateStore<PropertyWorkspace>;
  documents?: AggregateStore<StoredDocument>;
  passportEntries?: AggregateStore<PassportEntry>;
}) {
  const router = Router();

  router.post("/v1/properties", requireRole("customer", "operations", "platform_admin"), async (req, res) => {
    const body = parse(intakeSchema, req.body);
    const existing = (await deps.properties.list()).find((p) => !p.data.mergedInto && p.data.source.toLowerCase() === body.source.toLowerCase());
    if (existing) {
      throw new ProblemError(409, "possible-duplicate", "This property may already exist", `A property with the same source exists: ${existing.id}.`);
    }
    const id = newPropertyId(body.city);
    const actor = (res.locals.actor as Actor).id;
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
    // Documents keep moving after delivery (uploads, professional review): show their current state.
    const docs = (await deps.documents.list()).map((d) => d.data).filter((d) => d.propertyId === id && d.stored);
    // Owner entries join the Passport as they are added (SSOT 12): shown as owner reported until staff check them.
    const entries = deps.passportEntries ? (await deps.passportEntries.list()).map((e) => e.data).filter((e) => e.propertyId === id) : [];
    res.json({
      ...workspace.data,
      report: { ...workspace.data.report, documentCount: docs.length },
      records: { ...workspace.data.records, documents: docs.map(toPropertyDocument), missingDocuments: missingDocuments(docs), passport: mergePassport(workspace.data.records.passport, entries) },
    });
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
