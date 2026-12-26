import { pageParams, setNextCursor } from "../../http/paging.ts";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import { ownCorrectionView, type ReportCorrection } from "../../domain/report-corrections.ts";
import type { ReportRecord } from "../reports/reports-module.ts";
import type { StoredDecisionInputs } from "../decision/decision-module.ts";
import type { Design, DesignVersion } from "../../domain/design.ts";
import { ownerShareView, type PassportCorrection, type PassportShare } from "../../domain/passport-sharing.ts";
import { z } from "zod";
import type { StoredDocument } from "../../domain/documents.ts";
import type { InspectionJob } from "../../domain/inspection.ts";
import type { OpsJob } from "../../domain/operations.ts";
import {
  anonymiseCase,
  anonymiseJob,
  CONSENT_PURPOSES,
  consentChangeProblem,
  currentConsents,
  deletionPlan,
  deletionRequestProblem,
  eraseDocument,
  needsAcceptance,
  newConsent,
  pseudonym,
  signInId,
  signInRealm,
  type ConsentRecord,
  type DeletionOutcome,
  type ConsentSource,
  type DeletionRequest,
  type PolicyVersions,
} from "../../domain/privacy.ts";
import { customerView, type SupportCase } from "../../domain/support.ts";
import { param, parse, requirePermission, requireRole, type Actor } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import type { Integrations, ObjectStorage } from "../../platform/integrations.ts";
import { KeycloakAdminError } from "../../platform/keycloak-admin.ts";
import type { DesignImage } from "../../domain/design-images.ts";
import type { DesignRender } from "../../domain/design-renders.ts";
import { designPrivacy } from "../design/design-privacy.ts";
import { findEvery, type AggregateStore, type Stored } from "../../platform/store.ts";
import type { Project, QuoteRequest } from "../../domain/vendors.ts";
import type { PaymentRecord } from "../payments/payments-module.ts";
import type { PropertyRecord } from "../property/property-module.ts";
import { eraseEntry, type PassportEntry } from "../../domain/passport-entries.ts";
import { deviceView, type Device } from "../../domain/mobile.ts";
import { accountKey, type ArchiveInput } from "../../domain/accounts.ts";
import type { VendorPrivacy } from "../accounts/account-kinds.ts";
import type { Accounts, AccountSource } from "../accounts/accounts-module.ts";

/**
 * Privacy (SSOT 57, 59; DPDP Act): consent per purpose, the customer's data export, account deletion.
 * Staff carry out deletions (privacy.manage) once nothing is open; the plan says what is erased, anonymised and kept.
 */

export type PrivacyDeps = {
  consents: AggregateStore<ConsentRecord>;
  requests: AggregateStore<DeletionRequest>;
  policies: () => Promise<PolicyVersions>;
  properties: AggregateStore<PropertyRecord>;
  jobs: AggregateStore<OpsJob>;
  cases: AggregateStore<SupportCase>;
  documents: AggregateStore<StoredDocument>;
  /** Owner entries in the Passport; optional so older wiring keeps working. */
  passportEntries?: AggregateStore<PassportEntry>;
  devices?: AggregateStore<Device>;
  /** Purchase figures for the decision engine (personal financial data). */
  decisionInputs?: AggregateStore<StoredDecisionInputs>;
  /** Passport links (recipient names) and correction requests. */
  passportShares?: AggregateStore<PassportShare>;
  passportCorrections?: AggregateStore<PassportCorrection>;
  /** Reports hold the mistakes a customer reported in them. */
  reports?: AggregateStore<ReportRecord>;
  /** Design Studio designs and their versions (floor plans: security-sensitive, SSOT 137.13). */
  designs?: AggregateStore<Design>;
  designVersions?: AggregateStore<DesignVersion>;
  /** Photos kept with designs; their files are in storage. */
  designImages?: AggregateStore<DesignImage>;
  designRenders?: AggregateStore<DesignRender>;
  /** Vendor quote requests and projects (SSOT 37); optional so older wiring keeps working. */
  /** What the inspector's app shows of each booking. */
  inspectionJobs?: AggregateStore<InspectionJob>;
  quoteRequests?: AggregateStore<QuoteRequest>;
  vendorProjects?: AggregateStore<Project>;
  payments: AggregateStore<PaymentRecord>;
  storage: ObjectStorage;
  /** Unused accounts and the locked archive; null while switched off (then a deletion erases at once). */
  accounts?: Accounts | null;
  /** Vendors' own accounts; optional so older wiring keeps working. */
  vendorAccounts?: VendorPrivacy;
  signIns?: Integrations["signIns"];
};

const consentSchema = z.object({ purpose: z.enum(["service", "ai-training"]), granted: z.boolean() });
const deletionSchema = z.object({ reason: z.string().trim().max(1000).default("") });

/** Used by booking: true when the customer must accept the current terms and privacy notice first. */
export function consentGate(deps: Pick<PrivacyDeps, "consents" | "policies">) {
  return {
    async required(customerId: string): Promise<boolean> {
      return needsAcceptance((await findEvery(deps.consents, { customerId })).map((c) => c.data), customerId, await deps.policies());
    },
    async accept(customerId: string, source: ConsentSource): Promise<ConsentRecord> {
      const record = newConsent({ id: randomUUID(), customerId, purpose: "service", granted: true, policies: await deps.policies(), at: new Date().toISOString(), source });
      await deps.consents.save(record.id, record, 0);
      return record;
    },
  };
}

export function privacyRouter(deps: PrivacyDeps) {
  const router = Router();
  const staff = requirePermission("privacy.manage");
  const { designs, designVersions: versions, designImages: images, designRenders: renders, storage } = deps;
  const studio = designs && versions && images && renders ? designPrivacy({ designs, versions, images, renders, storage }) : null;

  const ownPropertyIds = async (customerId: string) => (await findEvery(deps.properties, { createdBy: customerId })).map((p) => p.id);
  /** Uploaded documents of the customer's properties. */
  const ownDocuments = async (propertyIds: string[]) => (await Promise.all(propertyIds.map((propertyId) => findEvery(deps.documents, { propertyId })))).flat();

  const ownReports = async (customerId: string) => (deps.reports ? deps.reports.getMany((await findEvery(deps.jobs, { customerId })).map((j) => j.id)) : []);

  async function planFor(customerId: string) {
    const plan = await fullPlan(customerId);
    const rules = deps.accounts?.rules;
    if (!rules) return plan;
    return { ...plan, retain: [{ what: "Name, contact details and address", why: `Moved to the locked archive for ${rules.archiveDays} days; with a payment, name and contact details for ${rules.billingYears} financial years. Then erased by itself.` }, ...plan.retain] };
  }

  async function fullPlan(customerId: string) {
    const propertyIds = await ownPropertyIds(customerId);
    const [jobs, cases, documents, consents] = await Promise.all([findEvery(deps.jobs, { customerId }), findEvery(deps.cases, { customerId }), ownDocuments(propertyIds), findEvery(deps.consents, { customerId })]);
    const entries = deps.passportEntries ? (await findEvery(deps.passportEntries, { ownerId: customerId })).filter((e) => e.data.status !== "ERASED").length : 0;
    const plan = deletionPlan({ customerId, jobs: jobs.map((j) => j.data), cases: cases.map((c) => c.data), documents: documents.map((d) => d.data), propertyIds, consents: consents.map((c) => c.data), passportEntries: entries });
    // Vendor work: an active project holds the deletion (the vendor is owed an outcome); the rest is anonymised.
    const [requests, projects] = await Promise.all([deps.quoteRequests ? findEvery(deps.quoteRequests, { customerId }) : [], deps.vendorProjects ? findEvery(deps.vendorProjects, { customerId }) : []]);
    const active = projects.filter((p) => ["AGREED", "IN_PROGRESS", "COMPLETED", "DISPUTED"].includes(p.data.status));
    const devices = deps.devices ? (await findEvery(deps.devices, { userId: customerId })).length : 0;
    const withDevices = devices
      ? { ...plan, erase: [...plan.erase, `${devices} phone${devices === 1 ? "" : "s"} or tablet${devices === 1 ? "" : "s"} you signed in on: name, app version and notification token.`], counts: { ...plan.counts, devicesErased: devices } }
      : plan;
    const figures = deps.decisionInputs ? (await findEvery(deps.decisionInputs, { ownerId: customerId })).filter((f) => f.data.status === "ACTIVE" && f.data.inputs).length : 0;
    const figuresPlan = figures
      ? { ...withDevices, erase: [...withDevices.erase, `Purchase figures you entered for ${figures} propert${figures === 1 ? "y" : "ies"} (price, costs, loan, comparable sales).`], counts: { ...withDevices.counts, decisionInputsErased: figures } }
      : withDevices;
    const links = deps.passportShares ? (await findEvery(deps.passportShares, { ownerId: customerId })).filter((x) => x.data.status === "LIVE").length : 0;
    const withFigures = links
      ? { ...figuresPlan, erase: [...figuresPlan.erase, `${links} Passport link${links === 1 ? "" : "s"} you created: withdrawn, with the recipients' names and the view log.`], counts: { ...figuresPlan.counts, passportLinksErased: links } }
      : figuresPlan;
    const designs = await studio?.plan(customerId);
    const withDesigns = designs ? { ...withFigures, erase: [...withFigures.erase, designs.line], counts: { ...withFigures.counts, designsErased: designs.count } } : withFigures;
    if (!requests.length && !projects.length) return withDesigns;
    return {
      ...withDesigns,
      holds: [...withDesigns.holds, ...active.map((p) => `Vendor project ${p.id} (${p.data.vendorName}) is still ${p.data.status.toLowerCase().replace(/_/g, " ")}. Finish, confirm or cancel it first.`)],
      anonymise: [...withDesigns.anonymise, `${requests.length} quote request${requests.length === 1 ? "" : "s"} and ${projects.length} vendor project${projects.length === 1 ? "" : "s"}: your name and contact removed; the vendor's quotes, invoices and completion record kept for them`],
      counts: { ...withDesigns.counts, vendorRecordsAnonymised: requests.length + projects.length },
    };
  }

  /** The plan for a request, whoever made it. */
  async function planOf(r: DeletionRequest) {
    if (r.audience !== "vendor") return planFor(r.customerId);
    const plan = await deps.vendorAccounts!.plan(signInId(r)), rules = deps.accounts?.rules;
    return rules && plan.erase.length ? { ...plan, retain: [{ what: "Name, contact details, business name and GSTIN", why: `Moved to the locked archive for ${rules.archiveDays} days. Then erased by itself.` }, ...plan.retain] } : plan;
  }

  /** A sign-in that is used again after the deletion belongs to a new account: a person has to look at it. */
  const usedAgain = async (r: DeletionRequest) => (r.audience === "vendor" ? deps.vendorAccounts!.known(signInId(r)) : (await deps.properties.find({ createdBy: r.customerId }, { limit: 1 })).length > 0);
  const nextStepOf = (r: DeletionRequest) => (r.signInRemovedAt ? "Nothing. The sign-in account is removed too." : `Delete the sign-in account in Keycloak (realm ${signInRealm(r)}, user id ${signInId(r)}).`);

  /** Removes the sign-in through Keycloak. Null: that realm is not connected. Throws when Keycloak did not do it. */
  async function removeSignIn(id: string, by: string): Promise<DeletionRequest | null> {
    const stored = await deps.requests.get(id), remover = stored && deps.signIns?.[stored.data.audience ?? "customer"];
    if (!stored || !remover) return null;
    if (await usedAgain(stored.data)) throw conflict("This sign-in was used for a new account after the deletion. Check it in Keycloak.");
    await remover.remove(signInId(stored.data));
    return (await deps.requests.save(id, { ...stored.data, signInRemovedAt: new Date().toISOString(), signInRemovedBy: by }, stored.version)).data;
  }

  /** The deletion is done either way; what fails here is tried again later. */
  const removeSignInLater = (id: string) => removeSignIn(id, "Automatic").catch((error: unknown) => {
    if (process.env.NODE_ENV !== "test") console.error(JSON.stringify({ level: "error", msg: "sign-in not removed after a deletion; will retry", requestId: id, error: String(error) }));
    return null;
  });

  async function retrySignIns(): Promise<void> {
    for (const r of await findEvery(deps.requests, { status: "COMPLETED" })) if (!r.data.signInRemovedAt && deps.signIns?.[r.data.audience ?? "customer"]) await removeSignInLater(r.id);
  }

  /**
   * Carries out the deletion. Safe to run again after a partial failure: everything already anonymised no longer
   * matches the customer, and the request stays RECEIVED until every step has succeeded.
   */
  async function carryOut(id: string, by: string, correlationId: string | null = null): Promise<DeletionRequest> {
    const stored = await deps.requests.get(id);
    if (!stored) throw notFound(`Deletion request ${id}`);
    if (stored.data.status !== "RECEIVED") throw conflict(`This request is already ${stored.data.status.toLowerCase()}.`);
    const customerId = stored.data.customerId;
    const plan = await planOf(stored.data);
    if (plan.holds.length) throw new ProblemError(409, "deletion-on-hold", "Deletion must wait", plan.holds.join(" "), plan.holds.map((message) => ({ field: "holds", code: "open", message })));
    if (stored.data.audience === "vendor") {
      const material = await deps.vendorAccounts!.material(signInId(stored.data), id);
      if (material) await deps.accounts?.lockAway(customerId, material);
      await deps.vendorAccounts!.erase(signInId(stored.data));
      return finish(stored, "Deleted vendor", plan.counts, by, correlationId);
    }
    await deps.accounts?.lockAway(customerId, await archiveMaterial(id, customerId, stored.data.customerName));

    const propertyIds = await ownPropertyIds(customerId);
    for (const d of await ownDocuments(propertyIds)) {
      if (d.data.objectKey === "") continue;
      await deps.storage.delete(d.data.objectKey);
      await deps.documents.save(d.id, eraseDocument(d.data), d.version);
    }
    // Before the jobs, which say whose reports they are. What was decided stays with the report; the customer's words do not.
    for (const r of await ownReports(customerId)) {
      const mine = (c: ReportCorrection) => c.from === "CUSTOMER" && c.byId === customerId;
      if (r.data.corrections?.some(mine)) await deps.reports?.save(r.id, { ...r.data, corrections: r.data.corrections.map((c) => (mine(c) ? { ...c, byId: pseudonym(id), byName: "Deleted customer", wrong: "", suggestion: "" } : c)) }, r.version);
    }
    for (const j of await findEvery(deps.jobs, { customerId })) {
      // The inspector's copy first: the booking is what says whose it is.
      const visit = await deps.inspectionJobs?.get(j.id);
      if (visit && (visit.data.accessContact || visit.data.customerNotes)) await deps.inspectionJobs!.save(j.id, { ...visit.data, accessContact: "", customerNotes: "" }, visit.version);
      await deps.jobs.save(j.id, anonymiseJob(j.data, id), j.version);
    }
    for (const c of await findEvery(deps.cases, { customerId })) await deps.cases.save(c.id, anonymiseCase(c.data, id), c.version);
    for (const p of await findEvery(deps.properties, { createdBy: customerId })) await deps.properties.save(p.id, { ...p.data, createdBy: pseudonym(id) }, p.version);
    for (const c of await findEvery(deps.consents, { customerId })) await deps.consents.save(c.id, { ...c.data, customerId: pseudonym(id) }, c.version);
    if (deps.passportEntries) {
      for (const e of await findEvery(deps.passportEntries, { ownerId: customerId })) if (e.data.status !== "ERASED") await deps.passportEntries.save(e.id, { ...eraseEntry(e.data), ownerId: pseudonym(id) }, e.version);
    }
    if (deps.passportShares) {
      const at = new Date().toISOString();
      for (const x of await findEvery(deps.passportShares, { ownerId: customerId })) {
        await deps.passportShares.save(x.id, { ...x.data, ownerId: pseudonym(id), recipientName: "", views: [], revokedAt: x.data.revokedAt ?? at, status: "ERASED" }, x.version);
      }
    }
    if (deps.passportCorrections) {
      // The decision stays with the property record; the owner's link to it and their words do not.
      for (const x of await findEvery(deps.passportCorrections, { ownerId: customerId })) {
        await deps.passportCorrections.save(x.id, { ...x.data, ownerId: pseudonym(id), text: "", documentIds: [], status: x.data.status === "OPEN" ? "WITHDRAWN" : x.data.status }, x.version);
      }
    }
    if (deps.decisionInputs) {
      for (const f of await findEvery(deps.decisionInputs, { ownerId: customerId })) await deps.decisionInputs.save(f.id, { ...f.data, ownerId: pseudonym(id), inputs: null, status: "ERASED" }, f.version);
    }
    await studio?.erase(customerId, pseudonym(id));
    if (deps.devices) {
      for (const d of await findEvery(deps.devices, { userId: customerId })) {
        await deps.devices.save(d.id, { ...d.data, userId: pseudonym(id), installationId: d.id, name: "Deleted device", pushToken: null, status: "REMOVED", removedAt: d.data.removedAt ?? new Date().toISOString(), removedBy: d.data.removedBy && d.data.removedBy !== customerId ? d.data.removedBy : "privacy" }, d.version);
      }
    }
    if (deps.quoteRequests) {
      for (const r of await findEvery(deps.quoteRequests, { customerId })) await deps.quoteRequests.save(r.id, { ...r.data, customerId: pseudonym(id), customerEmail: null, ...(r.data.design ? { design: { ...r.data.design, parts: r.data.design.parts.map((p) => ({ ...p, rooms: [] })) } } : {}) }, r.version);
    }
    if (deps.vendorProjects) {
      for (const p of await findEvery(deps.vendorProjects, { customerId })) {
        await deps.vendorProjects.save(p.id, { ...p.data, customerId: pseudonym(id), customerContact: { name: "Deleted customer", phone: null, email: null, sharedAt: p.data.customerContact.sharedAt } }, p.version);
      }
    }

    return finish(stored, "Deleted customer", plan.counts, by, correlationId);
  }

  async function finish(stored: Stored<DeletionRequest>, customerName: string, outcome: DeletionOutcome, by: string, correlationId: string | null): Promise<DeletionRequest> {
    const id = stored.id, next: DeletionRequest = { ...stored.data, customerName, status: "COMPLETED", closedAt: new Date().toISOString(), closedBy: by, outcome };
    await deps.requests.save(id, next, stored.version, [newEvent("CustomerDataDeleted", "privacy", id, { requestId: id, ...outcome }, correlationId)]);
    await deps.accounts?.markDeleted(stored.data.customerId);
    return (await removeSignInLater(id)) ?? next;
  }
  async function archiveMaterial(requestId: string, customerId: string, name: string): Promise<ArchiveInput> {
    const [jobs, properties] = await Promise.all([findEvery(deps.jobs, { customerId }), findEvery(deps.properties, { createdBy: customerId })]);
    const payments = (await Promise.all(jobs.map((j) => findEvery(deps.payments, { jobId: j.id })))).flat();
    return {
      requestId, name, email: null,
      bookings: jobs.map(({ data: j }) => ({ jobId: j.id, name: j.customerName, email: j.customerEmail ?? null, phone: j.customerPhone ?? null, accessContact: j.accessContact ?? "" })),
      payments: payments.map(({ data: p }) => ({ jobId: p.jobId, kind: p.kind, amountInr: p.amountInr, recordedAt: p.recordedAt })),
      properties: properties.map(({ data: p }) => ({ id: p.id, address: p.source })),
    };
  }

  /** What the part that looks after unused accounts asks (accounts-module.ts). */
  const source: AccountSource = {
    async customers() {
      const known = new Map<string, { id: string; name: string; email: string | null }>();
      for (const { data: p } of await findEvery(deps.properties, {})) if (p.createdBy) known.set(p.createdBy, { id: p.createdBy, name: "Customer", email: null });
      for (const j of (await findEvery(deps.jobs, {})).map((x) => x.data).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))) {
        if (j.customerId) known.set(j.customerId, { id: j.customerId, name: j.customerName, email: j.customerEmail ?? known.get(j.customerId)?.email ?? null });
      }
      return [...known.values()];
    },
    async holds({ id, audience }, deleting) {
      const asked = (await deps.requests.find({ customerId: id, status: "RECEIVED" })).some((r) => r.data.source !== "INACTIVITY") ? ["This person asked for deletion; staff carry it out."] : [];
      return [...asked, ...(audience === "vendor" ? await deps.vendorAccounts!.holds(id.slice("vendor:".length), deleting) : (await planFor(id)).holds)];
    },
    async remove({ id: customerId, audience, name, lastSeenAt }) {
      const requests = await deps.requests.find({ customerId });
      // Stopped just before the end last time: everything is erased, only the account does not say so yet.
      if (requests.some((r) => r.data.status === "COMPLETED" && (r.data.closedAt ?? "") >= lastSeenAt)) return;
      const open = requests.find((r) => r.data.status === "RECEIVED"), id = open?.id ?? `DEL-${randomUUID().slice(0, 8).toUpperCase()}`;
      if (!open) {
        await deps.requests.save(id, {
          id, customerId, customerName: name, reason: `Nobody has signed in since ${lastSeenAt.slice(0, 10)}.`, status: "RECEIVED", requestedAt: new Date().toISOString(),
          closedAt: null, closedBy: null, outcome: null, source: "INACTIVITY", ...(audience === "vendor" ? { audience } : {}),
        }, 0);
      }
      await carryOut(id, "Automatic");
    },
  };
  deps.accounts?.connect(source);

  /* ---------- customer ---------- */

  router.get("/v1/me/privacy", requireRole("customer"), async (_req, res) => {
    const actor = res.locals.actor as Actor;
    const [records, policies, requests] = await Promise.all([findEvery(deps.consents, { customerId: actor.id }), deps.policies(), deps.requests.find({ customerId: actor.id })]);
    const all = records.map((r) => r.data);
    const mine = requests.map((r) => r.data).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
    res.json({
      policies,
      purposes: CONSENT_PURPOSES,
      consents: currentConsents(all, actor.id),
      needsAcceptance: needsAcceptance(all, actor.id, policies),
      deletionRequest: mine[0] ?? null,
      ...(deps.accounts ? { kept: { archiveDays: deps.accounts.rules.archiveDays, billingYears: deps.accounts.rules.billingYears } } : {}),
    });
  });

  router.post("/v1/me/consents", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const body = parse(consentSchema, req.body);
    const problem = consentChangeProblem(body.purpose, body.granted);
    if (problem) throw new ProblemError(422, "consent-required", "This consent cannot be withdrawn here", problem);
    const record = newConsent({ id: randomUUID(), customerId: actor.id, purpose: body.purpose, granted: body.granted, policies: await deps.policies(), at: new Date().toISOString(), source: "account" });
    await deps.consents.save(record.id, record, 0, [newEvent("ConsentRecorded", "privacy", record.id, { purpose: record.purpose, granted: record.granted }, res.locals.correlationId)]);
    auditDetail(res, { action: `Consent ${body.granted ? "given" : "withdrawn"}: ${body.purpose}`, entityType: "consent", entityId: record.id, after: { purpose: record.purpose, granted: record.granted, termsVersion: record.termsVersion, privacyNoticeVersion: record.privacyNoticeVersion } });
    res.status(201).json(record);
  });

  /** Everything we hold about the signed-in customer, as JSON (DPDP right of access). Internal staff notes are not personal data of the customer and are left out. */
  router.post("/v1/me/data-export", requireRole("customer"), async (_req, res) => {
    const actor = res.locals.actor as Actor;
    const [properties, jobs, cases, consents, requests] = await Promise.all([
      findEvery(deps.properties, { createdBy: actor.id }), findEvery(deps.jobs, { customerId: actor.id }), findEvery(deps.cases, { customerId: actor.id }),
      findEvery(deps.consents, { customerId: actor.id }), findEvery(deps.requests, { customerId: actor.id }),
    ]);
    const myProperties = properties.map((p) => p.data);
    const myJobs = jobs.map((j) => j.data);
    const [documents, payments] = await Promise.all([ownDocuments(myProperties.map((p) => p.id)), Promise.all(myJobs.map((j) => findEvery(deps.payments, { jobId: j.id }))).then((p) => p.flat())]);
    auditDetail(res, { action: "Personal data exported by the customer", entityType: "customer", entityId: actor.id });
    res.setHeader("content-disposition", `attachment; filename="my-data-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({
      exportedAt: new Date().toISOString(),
      account: { id: actor.id, name: actor.name, email: actor.email ?? null },
      properties: myProperties,
      bookings: myJobs.map((j) => ({
        id: j.id, propertyId: j.propertyId, product: j.product, priceInr: j.priceInr, status: j.status, payment: j.payment, requestedAt: j.requestedAt, scheduledAt: j.scheduledAt,
        name: j.customerName, email: j.customerEmail ?? null, phone: j.customerPhone ?? null, whatsappOptIn: j.whatsappOptIn ?? false, accessContact: j.accessContact ?? "", notes: j.customerNotes,
      })),
      payments: payments.map((p) => p.data).map((p) => ({ jobId: p.jobId, kind: p.kind, amountInr: p.amountInr, method: p.method, recordedAt: p.recordedAt })),
      supportCases: cases.map((c) => c.data).map(customerView),
      documents: documents.map((d) => d.data).filter((d) => d.objectKey !== "").map((d) => ({ id: d.id, propertyId: d.propertyId, type: d.type, fileName: d.fileName, status: d.status, uploadedAt: d.uploadedAt })),
      consents: consents.map((c) => c.data).sort((a, b) => a.at.localeCompare(b.at)),
      deletionRequests: requests.map((r) => r.data),
      passportEntries: deps.passportEntries
        ? (await findEvery(deps.passportEntries, { ownerId: actor.id })).map((e) => e.data).filter((e) => e.status !== "ERASED").map(({ verifiedBy: _staff, verificationNote: _note, ...mine }) => mine)
        : [],
      quoteRequests: deps.quoteRequests ? (await findEvery(deps.quoteRequests, { customerId: actor.id })).map(({ data: { invitedVendorIds: _v, ...mine } }) => mine) : [],
      vendorProjects: deps.vendorProjects ? (await findEvery(deps.vendorProjects, { customerId: actor.id })).map((p) => p.data) : [],
      devices: deps.devices ? (await findEvery(deps.devices, { userId: actor.id })).map((d) => deviceView(d.data)) : [],
      passportLinks: deps.passportShares ? (await findEvery(deps.passportShares, { ownerId: actor.id })).filter((x) => x.data.status === "LIVE").map((x) => ownerShareView(x.data, new Date().toISOString())) : [],
      passportCorrections: deps.passportCorrections ? (await findEvery(deps.passportCorrections, { ownerId: actor.id })).map((x) => x.data) : [],
      reportCorrections: (await ownReports(actor.id)).flatMap((r) => r.data.corrections ?? []).filter((c) => c.from === "CUSTOMER" && c.byId === actor.id).map((c) => ({ jobId: c.jobId, ...ownCorrectionView(c) })),
      ...(studio ? await studio.export(actor.id) : { designs: [], designPhotos: [], designImagesMade: [] }),
      purchaseFigures: deps.decisionInputs ? (await findEvery(deps.decisionInputs, { ownerId: actor.id })).filter((f) => f.data.status === "ACTIVE" && f.data.inputs).map(({ data: { propertyId, inputs, updatedAt } }) => ({ propertyId, inputs, updatedAt })) : [],
    });
  });

  /** Asking for deletion and taking it back is the same for customers and vendors. */
  for (const audience of ["customer", "vendor"] as const) {
    if (audience === "vendor" && !deps.vendorAccounts) continue;
    const path = audience === "vendor" ? "/v1/partner/me/deletion-request" : "/v1/me/deletion-request";

    router.post(path, requireRole(audience), async (req, res) => {
      const actor = res.locals.actor as Actor, customerId = accountKey(audience, actor.id);
      const body = parse(deletionSchema, req.body);
      const problem = deletionRequestProblem((await deps.requests.find({ customerId })).map((r) => r.data), customerId);
      if (problem) throw conflict(problem);
      const request: DeletionRequest = {
        id: `DEL-${randomUUID().slice(0, 8).toUpperCase()}`, customerId, customerName: actor.name, reason: body.reason ?? "", status: "RECEIVED",
        requestedAt: new Date().toISOString(), closedAt: null, closedBy: null, outcome: null, ...(audience === "vendor" ? { audience } : {}),
      };
      await deps.requests.save(request.id, request, 0, [newEvent("DeletionRequested", "privacy", request.id, { requestId: request.id }, res.locals.correlationId)]);
      // The request counts, not the message about it.
      await deps.accounts?.askedForDeletion({ id: customerId, audience, name: actor.name, email: actor.email ?? null }).catch((error: unknown) => console.error(JSON.stringify({ level: "error", msg: "deletion message not queued", error: String(error) })));
      auditDetail(res, { action: "Account deletion requested", entityType: "deletion-request", entityId: request.id });
      res.status(201).json(request);
    });

    router.post(`${path}/cancel`, requireRole(audience), async (_req, res) => {
      const actor = res.locals.actor as Actor;
      const [open] = await deps.requests.find({ customerId: accountKey(audience, actor.id), status: "RECEIVED" });
      if (!open) throw notFound("Open deletion request");
      const next: DeletionRequest = { ...open.data, status: "CANCELLED", closedAt: new Date().toISOString(), closedBy: audience === "vendor" ? "Vendor" : "Customer" };
      await deps.requests.save(open.id, next, open.version);
      auditDetail(res, { action: `Account deletion request cancelled by the ${audience}`, entityType: "deletion-request", entityId: open.id });
      res.json(next);
    });
  }

  /** Everything we hold about the signed-in vendor, as JSON (DPDP right of access). */
  router.post("/v1/partner/me/data-export", requireRole("vendor"), async (_req, res) => {
    if (!deps.vendorAccounts) throw notFound("Vendor accounts");
    const actor = res.locals.actor as Actor, exportedAt = new Date().toISOString();
    const [held, requests] = await Promise.all([deps.vendorAccounts.export(actor.id), findEvery(deps.requests, { customerId: accountKey("vendor", actor.id) })]);
    auditDetail(res, { action: "Personal data exported by the vendor", entityType: "vendor", entityId: actor.id });
    res.setHeader("content-disposition", `attachment; filename="my-data-${exportedAt.slice(0, 10)}.json"`);
    res.json({ exportedAt, account: { id: actor.id, name: actor.name, email: actor.email ?? null }, ...held, deletionRequests: requests.map((r) => r.data) });
  });

  /** What a deletion would do, and the vendor's latest request. */
  router.get("/v1/partner/me/privacy", requireRole("vendor"), async (_req, res) => {
    if (!deps.vendorAccounts) throw notFound("Vendor accounts");
    const actor = res.locals.actor as Actor, customerId = accountKey("vendor", actor.id);
    const [requests, { holds, erase, retain }] = await Promise.all([deps.requests.find({ customerId }), planOf({ customerId, audience: "vendor" } as DeletionRequest)]);
    res.json({ deletionRequest: requests.map((r) => r.data).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0] ?? null, holds, erase, retain });
  });

  /* ---------- staff ---------- */

  router.get("/v1/admin/privacy/requests", staff, async (req, res) => {
    const page = pageParams(req);
    const rows = await deps.requests.find({}, page);
    setNextCursor(res, rows, page);
    res.json(rows.map((r) => r.data).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)));
  });

  router.get("/v1/admin/privacy/requests/:requestId", staff, async (req, res) => {
    const stored = await deps.requests.get(param(req, "requestId"));
    if (!stored) throw notFound(`Deletion request ${param(req, "requestId")}`);
    res.json({ request: stored.data, plan: stored.data.status === "RECEIVED" ? await planOf(stored.data) : null });
  });

  router.post("/v1/admin/privacy/requests/:requestId/complete", staff, async (req, res) => {
    const id = param(req, "requestId"), next = await carryOut(id, (res.locals.actor as Actor).name, res.locals.correlationId as string);
    auditDetail(res, { action: next.audience === "vendor" ? "Vendor data deleted" : "Customer data deleted", entityType: "deletion-request", entityId: id, after: next.outcome });
    res.json({ request: next, nextStep: nextStepOf(next) });
  });

  /** Tries again to remove the sign-in; where Keycloak is not connected, records that a person removed it by hand. */
  router.post("/v1/admin/privacy/requests/:requestId/sign-in-removed", staff, async (req, res) => {
    const id = param(req, "requestId"), by = (res.locals.actor as Actor).name, stored = await deps.requests.get(id);
    if (!stored) throw notFound(`Deletion request ${id}`);
    if (stored.data.status !== "COMPLETED") throw conflict("Carry out the deletion first.");
    if (stored.data.signInRemovedAt) throw conflict("The sign-in is already removed.");
    let next: DeletionRequest | null;
    try {
      next = await removeSignIn(id, by);
    } catch (e) {
      if (e instanceof KeycloakAdminError) throw new ProblemError(502, "identity-provider", "The sign-in service did not remove it", e.message);
      throw e;
    }
    next ??= (await deps.requests.save(id, { ...stored.data, signInRemovedAt: new Date().toISOString(), signInRemovedBy: `${by}, by hand` }, stored.version)).data;
    auditDetail(res, { action: "Sign-in removed after a deletion", entityType: "deletion-request", entityId: id });
    res.json({ request: next, nextStep: nextStepOf(next) });
  });

  return { router, retrySignIns };
}
