import express, { type Express } from "express";
import type { Config } from "./config.ts";
import type { ChecklistItem, InspectionJob } from "./domain/inspection.ts";
import type { OpsJob } from "./domain/operations.ts";
import type { PropertyWorkspace } from "./domain/property.ts";
import type { InspectorProfile } from "./domain/inspectors.ts";
import { reportCorrectionsRouter } from "./modules/reports/corrections-module.ts";
import { type Actor, authenticate, correlationId, cors, errorHandler, notFoundHandler, requestLog, securityHeaders } from "./http/middleware.ts";
import { evidenceRouter, type EvidenceRecord } from "./modules/evidence/evidence-module.ts";
import { inspectionRouter, toRulesDraft } from "./modules/inspection/inspection-module.ts";
import { coverageFromInspection, inspectionCorrection, reportFindingsFromInspection } from "./domain/inspection-handoff.ts";
import { intelligenceRouter, type AiRequestLog } from "./modules/intelligence/intelligence-module.ts";
import { registerNotifications } from "./modules/notifications/notifications-module.ts";
import { quoteSource, registerQuoteMessages } from "./modules/notifications/quote-messages.ts";
import { registerCustomerPush, registerInspectorPush } from "./modules/notifications/mobile-push.ts";
import type { ReportDraft } from "./domain/report.ts";
import { operationsRouter } from "./modules/operations/operations-module.ts";
import { currentWorkspace, propertyRouter, type PropertyRecord } from "./modules/property/property-module.ts";
import { adminRouter } from "./modules/admin/admin-module.ts";
import { customerRouter, prepareDelivery, buildWorkspace, upsertInspectionJob, type BookingSlot } from "./modules/customer/customer-module.ts";
import { inspectorsRouter } from "./modules/inspectors/inspectors-module.ts";
import { closePaymentLink, paymentsRouter, paymentWebhookRouter, type PaymentRecord } from "./modules/payments/payments-module.ts";
import { reportReadiness, reportsRouter, type ReportRecord } from "./modules/reports/reports-module.ts";
import { LocalDiskStorage } from "./platform/local-storage.ts";
import { localStorageRouter } from "./platform/local-storage-router.ts";
import { supportRouter } from "./modules/support/support-module.ts";
import { documentsRouter } from "./modules/documents/documents-module.ts";
import { documentReviewRouter } from "./modules/intelligence/document-review.ts";
import { reportDraftRouter } from "./modules/intelligence/report-draft.ts";
import { photoCheckRouter } from "./modules/intelligence/photo-check.ts";
import { propertiesAdminRouter } from "./modules/properties-admin/properties-admin-module.ts";
import { checklistsRouter } from "./modules/checklists/checklists-module.ts";
import type { SupportCase } from "./domain/support.ts";
import type { StoredDocument } from "./domain/documents.ts";
import { publishedVersion, type ChecklistVersion } from "./domain/checklists.ts";
import { managementRouter, currentSettings } from "./modules/management/management-module.ts";
import { SITE_CACHE, siteRouter } from "./modules/site/site-module.ts";
import { appConfigRouter, devicesRouter } from "./modules/mobile/mobile-module.ts";
import type { Device } from "./domain/mobile.ts";
import { clientErrorsRouter } from "./modules/observability/client-errors-module.ts";
import { staffRouter } from "./modules/staff/staff-module.ts";
import { rateLimits, trustProxy } from "./http/rate-limit.ts";
import { noCache, type Cache } from "./platform/cache.ts";
import type { RateLimitStore } from "./http/rate-limit-store.ts";
import type { AiCall } from "./domain/analytics.ts";
import type { PlatformSettings } from "./domain/settings.ts";
import { auditWrites, registerAuditCheck, MemoryAuditLog, PgAuditLog, type AuditLog } from "./platform/audit.ts";
import { EventBus, KafkaPublisherNotConfigured, NoopPublisher } from "./platform/events.ts";
import { idempotency, type IdempotencyStore } from "./http/idempotency.ts";
import { recordAiCall, recordDatabases, recordDomainEvent } from "./platform/metrics.ts";
import type { Account, ArchivedPerson } from "./domain/accounts.ts";
import { staffAccounts, vendorAccounts, vendorPrivacy } from "./modules/accounts/account-kinds.ts";
import { NotConfiguredStaffDirectory } from "./platform/staff-directory.ts";
import { accountsRouter, createAccounts, type Accounts } from "./modules/accounts/accounts-module.ts";
import type { ConsentRecord, DeletionRequest } from "./domain/privacy.ts";
import { consentGate, privacyRouter } from "./modules/privacy/privacy-module.ts";
import type { Integrations } from "./platform/integrations.ts";
import { OutboxRelay } from "./platform/outbox-relay.ts";
import { findEvery, MemoryOutbox, MemoryStore, PgStore, type AggregateStore, type Outbox } from "./platform/store.ts";
import { DATABASE_AREAS, type DatabaseArea, type Databases } from "./platform/databases.ts";
import inspectionFixture from "./fixtures/sample-inspection.json" with { type: "json" };
import operationsFixture from "./fixtures/sample-operations.json" with { type: "json" };
import workspaceFixture from "./fixtures/sample-workspace.json" with { type: "json" };
import type { CostItem } from "./domain/cost-library.ts";
import { costLibraryRouter } from "./modules/costs/cost-library-module.ts";
import type { PassportEntry } from "./domain/passport-entries.ts";
import { passportRouter } from "./modules/passport/passport-module.ts";
import { decisionRouter, type StoredDecisionInputs } from "./modules/decision/decision-module.ts";
import { sharedPassportRouter, sharingRouter } from "./modules/passport/sharing-module.ts";
import { catalogRouter, shownProducts } from "./modules/catalog/catalog-module.ts";
import { deleteDesignImages, designImagesRouter } from "./modules/design/design-images-module.ts";
import { deleteDesignRenders, designRendersRouter, renderWorkerRouter } from "./modules/design/design-renders-module.ts";
import { RENDER_LIMITS, type DesignRender } from "./domain/design-renders.ts";
import type { DesignImage } from "./domain/design-images.ts";
import { NoScanner } from "./platform/malware.ts";
import { designRouter } from "./modules/design/design-module.ts";
import { requestStatus } from "./domain/vendors.ts";
import { createDesignQuoteSource } from "./modules/design/design-quote-source.ts";
import { createReportSource } from "./modules/design/design-report-source.ts";
import { createDesignAssistant } from "./modules/design/design-assistant.ts";
import { MemoryRateLimitStore } from "./http/rate-limit-store.ts";
import type { Product } from "./domain/catalog.ts";
import type { Design, DesignVersion } from "./domain/design.ts";
import type { PassportCorrection, PassportShare } from "./domain/passport-sharing.ts";
import { vendorsRouter, type VendorStores } from "./modules/vendors/vendors-module.ts";

type DraftData = Parameters<typeof inspectionRouter>[0]["drafts"] extends AggregateStore<infer D> ? D : never;

/** Mobile defaults when no configuration is given (tests): every version accepted, no store links. */
const DEFAULT_MOBILE = {
  inspector: { minimumVersion: "0.0.0", latestVersion: "0.0.0", androidUrl: null, iosUrl: null },
  customer: { minimumVersion: "0.0.0", latestVersion: "0.0.0", androidUrl: null, iosUrl: null },
};

export type Stores = {
  devices: AggregateStore<Device>;
  properties: AggregateStore<PropertyRecord>;
  workspaces: AggregateStore<PropertyWorkspace>;
  inspectionJobs: AggregateStore<InspectionJob>;
  drafts: AggregateStore<DraftData>;
  opsJobs: AggregateStore<OpsJob>;
  bookingSlots: AggregateStore<BookingSlot>;
  evidence: AggregateStore<EvidenceRecord>;
  reports: AggregateStore<ReportRecord>;
  payments: AggregateStore<PaymentRecord>;
  inspectors: AggregateStore<InspectorProfile>;
  cases: AggregateStore<SupportCase>;
  documents: AggregateStore<StoredDocument>;
  checklists: AggregateStore<ChecklistVersion>;
  audit: AuditLog;
  outbox: Outbox;
  /** Areas whose database does not answer (PostgreSQL only). */
  unavailable?: () => Promise<DatabaseArea[]>;
  logAi: (entry: AiRequestLog) => Promise<void>;
  /** AI request log for usage and cost (W3). */
  aiCalls: () => Promise<AiCall[]>;
  settings: AggregateStore<PlatformSettings>;
  costLibrary: AggregateStore<CostItem>;
  passportEntries: AggregateStore<PassportEntry>;
  decisionInputs: AggregateStore<StoredDecisionInputs>;
  passportShares: AggregateStore<PassportShare>;
  passportCorrections: AggregateStore<PassportCorrection>;
  designs: AggregateStore<Design>;
  designVersions: AggregateStore<DesignVersion>;
  designImages: AggregateStore<DesignImage>;
  designRenders: AggregateStore<DesignRender>;
  products: AggregateStore<Product>;
  consents: AggregateStore<ConsentRecord>;
  deletionRequests: AggregateStore<DeletionRequest>;
  accounts: AggregateStore<Account>;
  archive: AggregateStore<ArchivedPerson>;
} & VendorStores;

export function memoryStores(): Stores & { aiLog: AiRequestLog[]; audit: MemoryAuditLog } {
  const outbox = new MemoryOutbox();
  const aiLog: AiRequestLog[] = [];
  return {
    properties: new MemoryStore(outbox),
    workspaces: new MemoryStore(outbox),
    inspectionJobs: new MemoryStore(outbox),
    drafts: new MemoryStore(outbox),
    opsJobs: new MemoryStore(outbox),
    bookingSlots: new MemoryStore(outbox),
    evidence: new MemoryStore(outbox),
    reports: new MemoryStore(outbox),
    payments: new MemoryStore(outbox),
    inspectors: new MemoryStore(outbox),
    cases: new MemoryStore(outbox),
    documents: new MemoryStore(outbox),
    checklists: new MemoryStore(outbox),
    settings: new MemoryStore(outbox),
    costLibrary: new MemoryStore(outbox),
    passportEntries: new MemoryStore(outbox),
    decisionInputs: new MemoryStore(outbox),
    passportShares: new MemoryStore(outbox),
    passportCorrections: new MemoryStore(outbox),
    designs: new MemoryStore(outbox),
    designVersions: new MemoryStore(outbox),
    designImages: new MemoryStore(outbox),
    designRenders: new MemoryStore(outbox),
    products: new MemoryStore(outbox),
    consents: new MemoryStore(outbox),
    deletionRequests: new MemoryStore(outbox),
    accounts: new MemoryStore(outbox),
    archive: new MemoryStore(outbox),
    vendors: new MemoryStore(outbox),
    quoteRequests: new MemoryStore(outbox),
    quotes: new MemoryStore(outbox),
    vendorProjects: new MemoryStore(outbox),
    partnerFiles: new MemoryStore(outbox),
    devices: new MemoryStore(outbox),
    aiCalls: async () => aiLog.map((e) => ({ feature: e.feature, provider: e.provider, model: e.model, inputTokens: e.inputTokens, outputTokens: e.outputTokens, latencyMs: e.latencyMs, status: e.status, at: e.at ?? new Date().toISOString() })),
    audit: new MemoryAuditLog(),
    outbox,
    aiLog,
    logAi: async (entry) => {
      aiLog.push({ ...entry, at: new Date().toISOString() });
    },
  };
}

/** Each store on its business area's database (ADR-005); the platform database holds settings, audit and the AI log. */
export function postgresStores(db: Databases): Stores {
  const at = (area: DatabaseArea) => db.pool(area);
  const platform = at("platform");
  return {
    properties: new PgStore(at("property"), "property.properties"),
    workspaces: new PgStore(at("reports"), "reports.workspaces"),
    inspectionJobs: new PgStore(at("inspection"), "inspection.jobs"),
    drafts: new PgStore(at("inspection"), "inspection.drafts"),
    opsJobs: new PgStore(at("operations"), "operations.jobs"),
    bookingSlots: new PgStore(at("operations"), "operations.booking_slots"),
    evidence: new PgStore(at("evidence"), "evidence.items"),
    reports: new PgStore(at("reports"), "reports.drafts"),
    payments: new PgStore(at("operations"), "payments.records"),
    inspectors: new PgStore(at("operations"), "inspectors.profiles"),
    cases: new PgStore(at("operations"), "support.cases"),
    documents: new PgStore(at("documents"), "documents.items"),
    checklists: new PgStore(at("inspection"), "inspection.checklists"),
    settings: new PgStore(at("platform"), "platform.settings"),
    costLibrary: new PgStore(at("reports"), "costs.library"),
    passportEntries: new PgStore(at("passport"), "passport.entries"),
    decisionInputs: new PgStore(at("property"), "property.decision_inputs"),
    passportShares: new PgStore(at("passport"), "passport.shares"),
    passportCorrections: new PgStore(at("passport"), "passport.corrections"),
    designs: new PgStore(at("design"), "design.designs"),
    designVersions: new PgStore(at("design"), "design.versions"),
    designImages: new PgStore(at("design"), "design.images"),
    designRenders: new PgStore(at("design"), "design.renders"),
    products: new PgStore(at("catalog"), "catalog.products"),
    consents: new PgStore(at("privacy"), "privacy.consents"),
    deletionRequests: new PgStore(at("privacy"), "privacy.deletion_requests"),
    accounts: new PgStore(at("privacy"), "privacy.accounts"),
    archive: new PgStore(at("privacy"), "privacy.archive"),
    vendors: new PgStore(at("partners"), "partners.vendors"),
    quoteRequests: new PgStore(at("partners"), "partners.quote_requests"),
    quotes: new PgStore(at("partners"), "partners.quotes"),
    vendorProjects: new PgStore(at("partners"), "partners.projects"),
    partnerFiles: new PgStore(at("partners"), "partners.files"),
    devices: new PgStore(at("platform"), "platform.devices"),
    aiCalls: async () => {
      const { rows } = await platform.query<{ feature: string; provider: string | null; model: string | null; input_tokens: number | null; output_tokens: number | null; latency_ms: number | null; status: string; created_at: Date }>(
        "select feature, provider, model, input_tokens, output_tokens, latency_ms, status, created_at from intelligence.ai_requests where created_at > now() - interval '400 days' order by created_at desc limit 100000",
      );
      return rows.map((r) => ({ feature: r.feature, provider: r.provider ?? "none", model: r.model, inputTokens: r.input_tokens, outputTokens: r.output_tokens, latencyMs: r.latency_ms, status: r.status, at: r.created_at.toISOString() }));
    },
    audit: new PgAuditLog(platform),
    unavailable: () => db.unavailable(),
    outbox: db.outbox,
    logAi: async (e) => {
      await platform.query(
        "insert into intelligence.ai_requests (feature, provider, model, prompt_version, input_tokens, output_tokens, latency_ms, status, property_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [e.feature, e.provider, e.model, e.promptVersion, e.inputTokens, e.outputTokens, e.latencyMs, e.status, e.propertyId],
      );
    },
  };
}

/** Loads the sample property, jobs and checklist if they are not there yet. */
/**
 * The first checklist, also without sample data: inspections fall back to it, and staff draft the next version from it
 * (Checklists in the staff app). Without it they could never publish one of their own.
 */
export async function ensureChecklist(stores: Stores): Promise<void> {
  if (!(await stores.checklists.get("RES-V0"))) {
    await stores.checklists.save("RES-V0", {
      id: "RES-V0", family: "RES", version: 0, title: "Residential resale inspection (sample v0 — replace with the engineer-reviewed taxonomy)", status: "PUBLISHED",
      items: checklist.map((i) => ({ ...i, taxonomy: null })), author: "sample", submittedAt: null, approvedBy: "sample", publishedAt: "2026-01-01T00:00:00+05:30",
      changeNote: "Sample checklist from SSOT Section 5",
    }, 0);
  }
}

export async function seedSampleData(stores: Stores): Promise<void> {
  const workspace = workspaceFixture as unknown as PropertyWorkspace;
  if (!(await stores.workspaces.get(workspace.property.id))) await stores.workspaces.save(workspace.property.id, workspace, 0);
  for (const job of (operationsFixture as unknown as { jobs: OpsJob[] }).jobs) {
    if (!(await stores.opsJobs.get(job.id))) await stores.opsJobs.save(job.id, job, 0);
  }
  // Sample inspectors (fictional). Real profiles are added in the Workforce app.
  for (const i of (operationsFixture as unknown as { inspectors: { id: string; name: string; city: string }[] }).inspectors) {
    if (!(await stores.inspectors.get(i.id))) {
      await stores.inspectors.save(i.id, { id: i.id, name: i.name, cities: [i.city], qualifications: ["Sample data"], active: true, userId: null, unavailable: [], dailyCapacity: 2 }, 0);
    }
  }
  await ensureChecklist(stores);
  for (const job of (inspectionFixture as unknown as { jobs: InspectionJob[] }).jobs) {
    if (!(await stores.inspectionJobs.get(job.id))) await stores.inspectionJobs.save(job.id, job, 0);
  }
  // Starter cost items for development and demos only: low confidence, marked unvalidated. A real deployment
  // starts with an empty library that admins fill from Phase 0 vendor quotes (SSOT 78).
  for (const item of STARTER_COST_ITEMS) {
    if (!(await stores.costLibrary.get(item.id))) await stores.costLibrary.save(item.id, item, 0);
  }
}

const starter = (id: string, title: string, system: CostItem["system"], unit: CostItem["unit"], minPerUnit: number, maxPerUnit: number, assumptions: string, exclusions: string): CostItem => ({
  id, title, system, unit, minPerUnit, maxPerUnit, cities: [], assumptions, exclusions, confidence: "LOW",
  source: "Sample starter range, not yet checked against local vendor quotes", active: true, updatedAt: "2026-12-15T00:00:00+05:30", updatedBy: "sample",
});

const STARTER_COST_ITEMS: CostItem[] = [
  starter("COST-SAMPLE-01", "Internal wall damp treatment and repainting", "Structure", "sq ft", 45, 90, "surface preparation, damp-proof coating and two coats of paint on accessible internal walls", "finding and fixing the water source, plaster replacement, external facade work"),
  starter("COST-SAMPLE-02", "Crack filling and repainting (non-structural)", "Structure", "running ft", 60, 140, "hairline to fine cracks in plaster, filler and touch-up paint", "structural assessment, crack monitoring, any structural repair"),
  starter("COST-SAMPLE-03", "Socket or switch replacement", "Electrical", "point", 350, 900, "standard modular fitting, labour and testing at one point", "rewiring, new circuits, distribution board work"),
  starter("COST-SAMPLE-04", "Distribution board labelling and check", "Electrical", "job", 2500, 7000, "a licensed electrician labels circuits and checks breakers and earthing at the board", "replacement of the board, rewiring, faults found during the check"),
  starter("COST-SAMPLE-05", "Bathroom fitting leak repair", "Plumbing", "fixture", 800, 2500, "replacing washers, connectors or seals at one visible fitting", "concealed pipe leaks, tile removal, waterproofing"),
  starter("COST-SAMPLE-06", "Bathroom waterproofing", "Plumbing", "room", 18000, 45000, "removing and relaying floor tiles with a waterproof membrane in one standard bathroom", "wall tiles, sanitary ware, concealed plumbing changes"),
  starter("COST-SAMPLE-07", "Balcony or window sealant renewal", "Exterior", "running ft", 40, 110, "removing old sealant and applying weather-grade sealant where reachable from inside", "scaffolding or rope access, glazing replacement"),
  starter("COST-SAMPLE-08", "Cracked floor tile replacement", "Interior", "sq ft", 120, 260, "matching tiles available, removing and relaying the affected tiles only", "whole-room retiling if no match is available, screed repairs"),
];

export const checklist = (inspectionFixture as unknown as { checklist: ChecklistItem[] }).checklist;

export function createApp(
  config: Config,
  stores: Stores,
  integrations: Integrations,
  options: { verifiers?: Parameters<typeof authenticate>[1]; rateLimitStore?: RateLimitStore; allowanceStore?: RateLimitStore; cache?: Cache; idempotencyStore?: IdempotencyStore } = {},
): { app: Express; relay: OutboxRelay; bus: EventBus; accounts: Accounts | null; retrySignIns: () => Promise<void> } {
  const bus = new EventBus(config.eventBroker.brokers ? new KafkaPublisherNotConfigured() : new NoopPublisher());
  registerNotifications(bus, integrations.notifier, { jobs: stores.opsJobs, customerAppUrl: config.customerAppUrl });
  registerQuoteMessages(bus, integrations.notifier, quoteSource({ requests: stores.quoteRequests, quotes: stores.quotes, vendors: stores.vendors, projects: stores.vendorProjects, jobs: stores.opsJobs }), { customer: config.customerAppUrl, partner: config.partnerAppUrl ?? "http://localhost:3003", studio: config.studioAppUrl ?? null });
  if (integrations.push) {
    registerInspectorPush(bus, integrations.push, { jobs: stores.opsJobs, inspectors: stores.inspectors, devices: stores.devices });
    registerCustomerPush(bus, integrations.push, { jobs: stores.opsJobs, devices: stores.devices });
  }
  registerAuditCheck(bus, stores.audit);
  bus.subscribe("*", "metrics", async (event) => recordDomainEvent(event));
  const relay = new OutboxRelay(stores.outbox.parts ?? stores.outbox, bus);

  const cache = options.cache ?? noCache;
  const app = express();
  app.disable("x-powered-by");
  // The real client address, from X-Forwarded-For, believed only from trusted proxies (the ingress, the web apps' servers).
  app.set("trust proxy", trustProxy(config.rateLimits?.trustedProxies ?? "loopback"));
  const limits = rateLimits(config.rateLimits?.enabled ?? false, options.rateLimitStore);
  app.use(securityHeaders);
  app.use(correlationId);
  app.use(requestLog);
  app.use(cors(config.corsOrigins));
  // Payment provider webhooks need the raw body and carry their own signature: before JSON parsing and sign-in.
  if (integrations.payments.provider !== "none") app.use(paymentWebhookRouter({ gateway: integrations.payments, jobs: stores.opsJobs, payments: stores.payments, audit: stores.audit }));
  // The image worker carries its own token, and sends pictures rather than JSON.
  const renders = { enabled: config.studio?.enabled ?? false, workerToken: config.studio?.render?.token ?? null, perDay: config.studio?.render?.perDay ?? RENDER_LIMITS.perDay, designs: stores.designs, versions: stores.designVersions, renders: stores.designRenders, products: shownProducts(stores.products), catalog: stores.products, storage: integrations.storage };
  app.use(renderWorkerRouter(renders));
  app.use(limits.byIp);
  app.use(express.json({ limit: "512kb" }));

  app.get("/healthz", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/readyz", async (_req, res) => {
    // Every request needs the platform database (settings, audit, limits). When another area's is down, only what
    // uses it fails; taking every copy out of service would turn that into a full outage.
    const down = (await stores.unavailable?.()) ?? [];
    recordDatabases(DATABASE_AREAS.map((area) => ({ area, up: !down.includes(area) })));
    if (down.includes("platform")) res.status(503).json({ status: "not-ready", unavailable: down });
    else res.json({ status: down.length ? "degraded" : "ready", storage: config.storage, objects: integrations.storage.provider, unavailable: down });
  });

  // Signed-URL uploads for local storage: the signature is the permission (like a cloud pre-signed URL).
  if (integrations.storage instanceof LocalDiskStorage) app.use(localStorageRouter(integrations.storage));
  // The banner, switches, cities and prices: public, before sign-in (no personal data).
  const platformSettings = async () => (await currentSettings(stores.settings)).data;
  const features = async () => (await platformSettings()).features;
  app.use(siteRouter({ settings: () => cache.through(SITE_CACHE, 60, platformSettings) }));
  app.use(clientErrorsRouter());
  app.use(appConfigRouter(config.mobile ?? DEFAULT_MOBILE));
  // Shared Passport links: lenders and lawyers have no account.
  app.use(sharedPassportRouter({ shares: stores.passportShares, workspaces: stores.workspaces, current: (w) => currentWorkspace({ documents: stores.documents, passportEntries: stores.passportEntries, passportCorrections: stores.passportCorrections }, w, { ownerView: false }) }));
  app.use(authenticate(config, options.verifiers));
  app.use(limits.byUser);
  const vendorDeps = { vendors: stores.vendors, projects: stores.vendorProjects, quotes: stores.quotes, files: stores.partnerFiles, storage: integrations.storage, now: () => new Date().toISOString() };
  const accounts = config.accounts?.enabled
    ? createAccounts({ rules: config.accounts.rules, accounts: stores.accounts, archive: stores.archive, audit: stores.audit, email: integrations.email ?? null,
        appUrls: { customer: config.customerAppUrl, vendor: config.partnerAppUrl ?? "http://localhost:3003", staff: config.staffAppUrl ?? "http://localhost:3002" },
        kinds: [
          vendorAccounts(vendorDeps),
          staffAccounts(integrations.staff ?? new NotConfiguredStaffDirectory()),
        ] })
    : null;
  if (accounts) app.use((_req, res, next) => { accounts.visit(res.locals.actor as Actor); next(); });
  app.use(auditWrites(stores.audit));
  app.use(idempotency(options.idempotencyStore));
  app.use(propertyRouter({ properties: stores.properties, workspaces: stores.workspaces, documents: stores.documents, passportEntries: stores.passportEntries, decisionInputs: stores.decisionInputs, passportCorrections: stores.passportCorrections }));
  app.use(decisionRouter({ inputs: stores.decisionInputs, properties: stores.properties, workspaces: stores.workspaces, current: (w) => currentWorkspace({ documents: stores.documents, passportEntries: stores.passportEntries, decisionInputs: stores.decisionInputs, passportCorrections: stores.passportCorrections }, w, { ownerView: true }) }));
  app.use(sharingRouter({ shares: stores.passportShares, corrections: stores.passportCorrections, properties: stores.properties, workspaces: stores.workspaces, documents: stores.documents, siteUrl: config.customerAppUrl }));
  // AI changes to a design cost money: a daily allowance per customer, shared by every copy.
  const aiCounter = options.allowanceStore ?? options.rateLimitStore ?? new MemoryRateLimitStore();
  const designAssistant = createDesignAssistant({
    llm: integrations.llm,
    configured: integrations.llm.name !== "not-configured",
    allowUnevaluated: config.ai?.allowUnevaluated ?? false,
    log: async (entry) => { recordAiCall(entry); await stores.logAi(entry); },
    allowance: async (userId) => (await aiCounter.hit([{ key: `design-ai:user:${userId}`, limit: { limit: config.studio?.aiDailyLimit ?? 40, windowSeconds: 86_400 } }], Date.now()))[0] === 0,
  });
  const scanner = integrations.scanner ?? new NoScanner("not-configured");
  app.use(designImagesRouter({ enabled: config.studio?.enabled ?? false, designs: stores.designs, images: stores.designImages, storage: integrations.storage, scanner }));
  app.use(designRendersRouter(renders));
  app.use(designRouter({ deleteImages: async (designId) => { await deleteDesignImages({ images: stores.designImages, storage: integrations.storage }, { designId }); await deleteDesignRenders({ renders: stores.designRenders, storage: integrations.storage }, { designId }); }, enabled: config.studio?.enabled ?? false, designs: stores.designs, versions: stores.designVersions, properties: stores.properties, assistant: designAssistant, report: createReportSource({ workspaces: stores.workspaces, jobs: stores.opsJobs, drafts: stores.drafts }), customerAppUrl: config.customerAppUrl, rates: stores.costLibrary, products: shownProducts(stores.products), openQuotes: async (designId) => (await findEvery(stores.quoteRequests, { designId })).some((r) => requestStatus(r.data, new Date().toISOString()) === "OPEN") }));
  const checklistFor = async (jobId: string) => {
    const job = await stores.inspectionJobs.get(jobId);
    const version = job ? await stores.checklists.get(job.data.checklistId) : null;
    return version ? version.data.items : checklist;
  };
  const currentChecklistId = async () => publishedVersion((await stores.checklists.list()).map((c) => c.data), "RES")?.id ?? "RES-V0";
  app.use(inspectionRouter({ jobs: stores.inspectionJobs, drafts: stores.drafts, checklistFor, opsJobs: stores.opsJobs, inspectors: stores.inspectors, storedPhotos: async (jobId) => new Map((await findEvery(stores.evidence, { jobId, status: "STORED" })).map((e) => [e.id, e.data.checklistItemId])) }));
  const policies = async () => (await currentSettings(stores.settings)).data.policies;
  app.use(customerRouter({ properties: stores.properties, workspaces: stores.workspaces, jobs: stores.opsJobs, slots: stores.bookingSlots, documents: stores.documents, payments: integrations.payments, customerAppUrl: config.customerAppUrl, settings: platformSettings, consent: consentGate({ consents: stores.consents, policies }) }));
  const correction = async (report: ReportDraft) => {
    const draft = await stores.drafts.get(report.jobId);
    return draft?.data.submittedAt ? inspectionCorrection(report, toRulesDraft(draft.data), await checklistFor(report.jobId)) : null;
  };
  const inspected = async (jobId: string) => {
    const draft = await stores.drafts.get(jobId);
    return draft?.data.submittedAt ? coverageFromInspection(toRulesDraft(draft.data), await checklistFor(jobId)) : null;
  };
  app.use(
    operationsRouter({
      jobs: stores.opsJobs,
      inspectors: stores.inspectors,
      reportReadiness: (jobId) => reportReadiness(stores.reports, jobId, correction, inspected),
      prepareDelivery: (job) => prepareDelivery(stores, job),
      onCancelled: (job) => closePaymentLink(integrations.payments, job),
      prepareSchedule: async (job) => upsertInspectionJob(stores, job, await currentChecklistId()),
    }),
  );
  app.use(
    reportsRouter({
      reports: stores.reports,
      jobs: stores.opsJobs,
      correction,
      inspected,
      inspectionFindings: async (jobId) => {
        const draft = await stores.drafts.get(jobId);
        return draft?.data.submittedAt ? reportFindingsFromInspection(toRulesDraft(draft.data), await checklistFor(jobId)) : null;
      },
    }),
  );
  app.use(paymentsRouter({ payments: stores.payments, jobs: stores.opsJobs, gateway: integrations.payments }));
  app.use(inspectorsRouter({ inspectors: stores.inspectors, jobs: stores.opsJobs }));
  app.use(supportRouter({ cases: stores.cases, jobs: stores.opsJobs }));
  app.use(devicesRouter({ devices: stores.devices }));
  app.use(accountsRouter({ accounts: stores.accounts, archive: stores.archive, service: accounts, emailConnected: Boolean(integrations.email) }));
  const privacy = privacyRouter({ accounts, vendorAccounts: vendorPrivacy(vendorDeps), ...(integrations.signIns ? { signIns: integrations.signIns } : {}), consents: stores.consents, requests: stores.deletionRequests, policies, passportEntries: stores.passportEntries, decisionInputs: stores.decisionInputs, passportShares: stores.passportShares, passportCorrections: stores.passportCorrections, reports: stores.reports, designs: stores.designs, designVersions: stores.designVersions, designImages: stores.designImages, designRenders: stores.designRenders, devices: stores.devices, inspectionJobs: stores.inspectionJobs, quoteRequests: stores.quoteRequests, vendorProjects: stores.vendorProjects, properties: stores.properties, jobs: stores.opsJobs, cases: stores.cases, documents: stores.documents, payments: stores.payments, storage: integrations.storage });
  app.use(privacy.router);
  app.use(staffRouter({ ...(integrations.staff ? { directory: integrations.staff } : {}) }));
  app.use(documentsRouter({ audit: stores.audit, documents: stores.documents, properties: stores.properties, storage: integrations.storage, scanner, features }));
  app.use(documentReviewRouter({ documents: stores.documents, storage: integrations.storage, llm: integrations.llm, allowUnevaluated: config.ai?.allowUnevaluated ?? false, log: async (entry) => { recordAiCall(entry); await stores.logAi(entry); } }));
  app.use(reportCorrectionsRouter({ reports: stores.reports, jobs: stores.opsJobs, workspaces: stores.workspaces, properties: stores.properties, buildWorkspace: (job, record) => buildWorkspace(stores, job, record) }));
  app.use(reportDraftRouter({ reports: stores.reports, jobs: stores.opsJobs, llm: integrations.llm, allowUnevaluated: config.ai?.allowUnevaluated ?? false, log: async (entry) => { recordAiCall(entry); await stores.logAi(entry); } }));
  app.use(costLibraryRouter({ items: stores.costLibrary }));
  app.use(catalogRouter({ products: stores.products, cache, storage: integrations.storage, scanner, studio: config.studio?.enabled ?? false }));
  app.use(passportRouter({ entries: stores.passportEntries, properties: stores.properties, documents: stores.documents }));
  app.use(
    vendorsRouter({
      audit: stores.audit,
      vendors: stores.vendors,
      quoteRequests: stores.quoteRequests,
      quotes: stores.quotes,
      vendorProjects: stores.vendorProjects,
      partnerFiles: stores.partnerFiles,
      properties: stores.properties,
      workspaces: stores.workspaces,
      evidence: stores.evidence,
      jobs: stores.opsJobs,
      passportEntries: stores.passportEntries,
      storage: integrations.storage,
      scanner,
      designs: createDesignQuoteSource({ enabled: config.studio?.enabled ?? false, designs: stores.designs, versions: stores.designVersions, properties: stores.properties, rates: stores.costLibrary }),
    }),
  );
  app.use(propertiesAdminRouter({ ...stores, jobs: stores.opsJobs }));
  app.use(checklistsRouter({ checklists: stores.checklists }));
  app.use(
    managementRouter({
      config, integrations, settings: stores.settings, cache, properties: stores.properties, jobs: stores.opsJobs, payments: stores.payments, cases: stores.cases, aiCalls: stores.aiCalls,
    }),
  );
  app.use(adminRouter({ jobs: stores.opsJobs, inspectors: stores.inspectors, audit: stores.audit }));
  app.use(evidenceRouter({ audit: stores.audit, evidence: stores.evidence, storage: integrations.storage, scanner, inspectors: stores.inspectors, opsJobs: stores.opsJobs }));
  app.use(
    photoCheckRouter({
      evidence: stores.evidence,
      storage: integrations.storage,
      llm: integrations.llm,
      allowUnevaluated: config.ai?.allowUnevaluated ?? false,
      log: async (entry) => { recordAiCall(entry); await stores.logAi(entry); },
      itemFor: async (jobId, itemId) => {
        const item = (await checklistFor(jobId)).find((i) => i.id === itemId);
        if (!item) return null;
        const draft = await stores.drafts.get(jobId);
        return { label: item.label, category: item.category, observation: draft?.data.results[itemId]?.observation ?? "" };
      },
    }),
  );
  app.use(intelligenceRouter({ allowUnevaluated: config.ai?.allowUnevaluated ?? false, workspaces: stores.workspaces, properties: stores.properties, llm: integrations.llm, features, log: async (entry) => { recordAiCall(entry); await stores.logAi(entry); } }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, relay, bus, accounts, retrySignIns: privacy.retrySignIns };
}
