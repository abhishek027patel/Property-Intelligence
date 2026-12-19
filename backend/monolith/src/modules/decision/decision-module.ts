import { Router } from "express";
import { z } from "zod";
import { decide, decisionInputProblems, emptyDecisionInputs, type DecisionInputs, type DecisionView } from "../../domain/decision.ts";
import type { PropertyWorkspace } from "../../domain/property.ts";
import { sampleDecision, sampleDecisionInputs } from "../../domain/sample-decision.ts";
import { param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { AggregateStore } from "../../platform/store.ts";
import type { PropertyRecord } from "../property/property-module.ts";

/** The buyer's purchase figures for one property. Personal financial data: exported and erased with the account. */
export type StoredDecisionInputs = { propertyId: string; ownerId: string; inputs: DecisionInputs | null; updatedAt: string; status: "ACTIVE" | "ERASED" };

const amount = z.number().nonnegative().max(1e12).nullable();
const range = z.object({ min: z.number().nonnegative().max(1e12), max: z.number().nonnegative().max(1e12) }).nullable();
const inputsSchema = z.object({
  askingPrice: amount,
  agreedPrice: amount,
  areaSqft: z.number().positive().max(1e6).nullable(),
  stampDutyPercent: z.number().min(0).max(100).nullable(),
  registrationInr: amount,
  brokeragePercent: z.number().min(0).max(100).nullable(),
  legalFeesInr: amount,
  societyChargesInr: amount,
  interiors: range,
  furniture: range,
  loan: z.object({ amountInr: z.number().positive().max(1e12), annualRatePercent: z.number().min(0).max(50), years: z.number().int().min(1).max(40) }).nullable(),
  insurancePerYearInr: amount,
  maintenancePerMonthInr: amount,
  comparables: z.array(z.object({ price: z.number().positive().max(1e12), areaSqft: z.number().positive().max(1e6).nullable(), date: z.string().date(), source: z.string().trim().min(1).max(200) })).max(20),
});

export const todayInIndia = (now = Date.now()) => new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);

export async function storedInputs(store: AggregateStore<StoredDecisionInputs> | undefined, propertyId: string): Promise<DecisionInputs | null> {
  if (!store) return null;
  const s = await store.get(propertyId);
  return s && s.data.status === "ACTIVE" ? s.data.inputs : null;
}

/**
 * Decision engine (SSOT 11, 15, 16, A.19). The buyer enters purchase figures; the shared rules in @pi/domain/decision
 * work out the total cost, the negotiation view, risks, unknowns and the decision record. Computed on every read, so
 * a new rules version or a changed report is reflected at once. Only the owner of the property sees or edits it.
 */
export function decisionRouter(deps: { inputs: AggregateStore<StoredDecisionInputs>; properties: AggregateStore<PropertyRecord>; workspaces: AggregateStore<PropertyWorkspace>; current: (w: PropertyWorkspace) => Promise<PropertyWorkspace> }) {
  const router = Router();

  async function load(actor: Actor, propertyId: string) {
    const [property, workspace] = await Promise.all([deps.properties.get(propertyId), deps.workspaces.get(propertyId)]);
    if (workspace?.data.isSample) return { workspace: workspace.data, sample: true };
    if (!property || property.data.createdBy !== actor.id) throw notFound(`Property ${propertyId}`);
    if (!workspace) throw new ProblemError(409, "no-report-yet", "No report yet", "The decision view needs a delivered report for this property.");
    // With the property's current documents, so missing documents count as unknowns.
    return { workspace: await deps.current(workspace.data), sample: false };
  }

  const view = (w: PropertyWorkspace, inputs: DecisionInputs | null, updatedAt: string | null): DecisionView => {
    const now = new Date().toISOString();
    return { inputs, updatedAt, decision: decide(w, inputs ?? emptyDecisionInputs(), todayInIndia(), now) };
  };

  router.get("/v1/properties/:propertyId/decision", requireRole("customer"), async (req, res) => {
    const propertyId = param(req, "propertyId");
    const { workspace, sample } = await load(res.locals.actor as Actor, propertyId);
    if (sample) {
      const body: DecisionView = { inputs: sampleDecisionInputs, updatedAt: null, decision: sampleDecision(workspace) };
      res.json(body);
      return;
    }
    const stored = await deps.inputs.get(propertyId);
    const active = stored && stored.data.status === "ACTIVE" ? stored.data : null;
    res.setHeader("cache-control", "private, no-store");
    res.json(view(workspace, active?.inputs ?? null, active?.updatedAt ?? null));
  });

  router.put("/v1/properties/:propertyId/decision/inputs", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const propertyId = param(req, "propertyId");
    const { workspace, sample } = await load(actor, propertyId);
    if (sample) throw new ProblemError(403, "sample-property", "This is the sample property", "Figures cannot be saved on the sample property.");
    const inputs = parse(inputsSchema, req.body) as DecisionInputs;
    const problems = decisionInputProblems(inputs, todayInIndia());
    if (problems.length) throw new ProblemError(422, "invalid-decision-inputs", "Some figures need correcting", problems.join(" "), problems.map((message) => ({ field: "inputs", code: "invalid", message })));
    const stored = await deps.inputs.get(propertyId);
    const updatedAt = new Date().toISOString();
    const record: StoredDecisionInputs = { propertyId, ownerId: actor.id, inputs, updatedAt, status: "ACTIVE" };
    // Events and the audit log never carry the figures themselves.
    await deps.inputs.save(propertyId, record, stored?.version ?? 0, [newEvent("DecisionInputsSaved", "property", propertyId, { propertyId, comparables: inputs.comparables.length, loan: inputs.loan !== null }, res.locals.correlationId)]);
    auditDetail(res, { action: "Purchase figures saved by the owner", entityType: "property", entityId: propertyId });
    res.json(view(workspace, inputs, updatedAt));
  });

  return router;
}
