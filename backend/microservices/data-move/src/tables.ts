import { toPropertyDocument, type StoredDocument } from "../../../../packages/domain/src/documents.ts";

/**
 * Where each record of the monolith lives in the services, and back. `out` gives the rows for one record: its own (the first
 * one) and the copies other services keep of it. `back` rebuilds the record from its own row. Every record is taken there
 * and back in memory before it is written, so a field that has no place yet stops the move instead of getting lost.
 */
export type Json = Record<string, unknown>;
export type Service = "property" | "inspection" | "documents" | "partners" | "evidence" | "ai" | "design" | "catalog" | "account" | "notifications" | "audit";
export type Row = { db: Service; table: string; key: string; row: Json };
export type Stored = { id: string; version: number; data: Json; updated_at: string };
export type Kind = { from: string; own: { db: Service; table: string }; id: string; out(s: Stored, facts: Facts): Row[]; back(row: Json): Json };
/** What a row needs from other records. */
export type Facts = { customerNames: Map<string, string>; pinned: Map<string, { address?: unknown; checklistId?: unknown }> };

const iso = (v: unknown) => (v === null || v === undefined ? null : new Date(String(v)).toISOString());
const day = (v: unknown) => (v === null || v === undefined ? null : String(v).slice(0, 10));
/** The Java services write a moment inside JSON as seconds since 1970; the monolith and our apps read it as text. */
function moments(v: unknown, key = ""): unknown {
  if (Array.isArray(v)) return v.map((x) => moments(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, moments(x, k)]));
  return typeof v === "number" && /^at$|At$/.test(key) ? new Date(Math.floor(v * 1000)).toISOString() : v;
}
/** Leaves out what is not there, as the monolith does. */
const some = (o: Json) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
const row = (db: Service, table: string, key: string, r: Json): Row => ({ db, table, key, row: r });

/** A record kept as it is, with columns beside it to look for. */
function body(from: string, db: Service, table: string, columns: (d: Json, s: Stored) => Json, copies: (d: Json, s: Stored, f: Facts) => Row[] = () => []): Kind {
  return { from, own: { db, table }, id: "id", out: (s, f) => [row(db, table, "id", { id: s.id, body: s.data, ...columns(s.data, s) }), ...copies(s.data, s, f)], back: (r) => moments(r.body) as Json };
}
/** The same table on both sides: services that run the monolith's own modules. */
const same = (table: string, db: Service, to = table): Kind => ({ from: table, own: { db, table: to }, id: "id", out: (s) => [row(db, to, "id", { ...s })], back: (r) => r.data as Json });
/** The Java services count versions from 0 and add one for the ETag. */
const java = (s: Stored) => s.version - 1;

export const KINDS: Kind[] = [
  {
    from: "property.properties", own: { db: "property", table: "properties" }, id: "id",
    out: ({ data: d, ...s }, f) => [
      row("property", "properties", "id", {
        id: s.id, title: d.title, type: d.type, location: d.location, source: d.source, source_mode: d.sourceMode, intent: d.intent, bedrooms: d.bedrooms, area: d.area, created_by: d.createdBy,
        created_at: d.createdAt, consent_accepted_at: d.consentAcceptedAt, merged_into: d.mergedInto ?? null, created_by_name: f.customerNames.get(String(d.createdBy)) ?? null, version: s.version - 1,
      }),
      row("inspection", "property_view", "id", { id: s.id, title: d.title, location: d.location, address: d.sourceMode === "address" ? d.source : `${String(d.location)} — listing: ${String(d.source)}`, created_by: d.createdBy, type: d.type, updated_at: s.updated_at }),
      row("documents", "documents_propertyview", "id", { id: s.id, title: d.title, location: d.location, created_by: d.createdBy, type: d.type }),
      row("ai", "property_owner", "property_id", { property_id: s.id, created_by: d.createdBy }),
    ],
    back: (r) => ({
      id: r.id, title: r.title, type: r.type, location: r.location, source: r.source, sourceMode: r.source_mode, intent: r.intent, bedrooms: r.bedrooms, area: r.area, createdBy: r.created_by,
      createdAt: iso(r.created_at), consentAcceptedAt: iso(r.consent_accepted_at), ...some({ mergedInto: r.merged_into }),
    }),
  },
  {
    from: "reports.workspaces", own: { db: "property", table: "workspaces" }, id: "property_id",
    out: ({ data: d, ...s }) => {
      const findings = ((d.report as Json | undefined)?.findings ?? []) as Json[];
      return [
        row("property", "workspaces", "property_id", { property_id: s.id, body: d, is_sample: d.isSample === true, updated_at: s.updated_at }),
        row("ai", "workspace_view", "property_id", { property_id: s.id, body: d, is_sample: d.isSample === true }),
        row("documents", "documents_reportfindings", "property_id", { property_id: s.id, findings: findings.map((x) => ({ id: x.id, evidence: ((x.evidence ?? []) as Json[]).map((e) => ({ id: e.id, caption: e.caption })), estimate: x.estimate ?? null, estimateBasis: x.estimateBasis ?? null })) }),
      ];
    },
    back: (r) => r.body as Json,
  },
  {
    from: "property.decision_inputs", own: { db: "property", table: "purchase_figures" }, id: "property_id",
    out: ({ data: d, ...s }) => [row("property", "purchase_figures", "property_id", { property_id: s.id, owner_id: d.ownerId, status: d.status, inputs: d.inputs, updated_at: d.updatedAt, version: s.version - 1 })],
    back: (r) => ({ propertyId: r.property_id, ownerId: r.owner_id, status: r.status, inputs: r.inputs, updatedAt: r.updated_at }),
  },
  body("passport.entries", "property", "passport_entries", (d, s) => ({ property_id: d.propertyId, owner_id: d.ownerId, status: d.status, version: java(s) })),
  body("passport.shares", "property", "passport_shares", (d, s) => ({ property_id: d.propertyId, owner_id: d.ownerId, status: d.status, token_hash: d.tokenHash, version: java(s) })),
  body("passport.corrections", "property", "passport_corrections", (d, s) => ({ property_id: d.propertyId, owner_id: d.ownerId, event_id: d.eventId, status: d.status, version: java(s) })),
  {
    from: "operations.jobs", own: { db: "inspection", table: "jobs" }, id: "id",
    out: ({ data: d, ...s }, f) => {
      const offer = d.offer as Json | null | undefined, link = d.paymentLink as Json | null | undefined, pinned = f.pinned.get(s.id);
      return [
        row("inspection", "jobs", "id", {
          id: s.id, property_id: d.propertyId, property_title: d.propertyTitle, city: d.city, customer_name: d.customerName, product: d.product, price_inr: d.priceInr, payment: d.payment, status: d.status,
          requested_at: d.requestedAt, scheduled_at: d.scheduledAt, inspector_id: d.inspectorId, customer_notes: d.customerNotes, internal_notes: d.internalNotes, qa: d.qa, audit: d.audit, version: s.version - 1,
          customer_id: d.customerId ?? null, customer_email: d.customerEmail ?? null, customer_phone: d.customerPhone ?? null, whatsapp_opt_in: d.whatsappOptIn ?? false, access_contact: d.accessContact ?? "",
          address: pinned?.address ?? null, checklist_id: pinned?.checklistId ?? null, payment_link_id: link?.id ?? null, payment_link_url: link?.url ?? null, payment_link_expires_at: link?.expiresAt ?? null,
          list_price_inr: d.listPriceInr ?? null, discount_inr: d.discountInr ?? 0, offer_id: offer?.id ?? null, offer_label: offer?.label ?? null, offer_code: offer?.code ?? null,
          returned: d.returned ?? null, payment_review: d.paymentReview ?? null,
        }),
        row("property", "job_view", "job_id", {
          job_id: s.id, property_id: d.propertyId, product: d.product, price_inr: d.priceInr, status: d.status, payment: d.payment, requested_at: d.requestedAt, scheduled_at: d.scheduledAt, updated_at: s.updated_at,
          list_price_inr: d.listPriceInr ?? null, discount_inr: d.discountInr ?? 0, offer_label: offer?.label ?? null,
        }),
        row("documents", "documents_jobview", "job_id", { job_id: s.id, customer_id: d.customerId ?? null, property_id: d.propertyId, payment: d.payment, status: d.status }),
        row("evidence", "job_view", "job_id", { job_id: s.id, inspector_id: d.inspectorId, customer_id: d.customerId ?? null, status: d.status }),
      ];
    },
    back: (r) => ({
      id: r.id, propertyId: r.property_id, propertyTitle: r.property_title, city: r.city, customerName: r.customer_name, product: r.product, priceInr: r.price_inr, payment: r.payment, status: r.status,
      requestedAt: iso(r.requested_at), scheduledAt: iso(r.scheduled_at), inspectorId: r.inspector_id, customerNotes: r.customer_notes, internalNotes: r.internal_notes, qa: r.qa, audit: moments(r.audit),
      ...some({ customerId: r.customer_id }), customerEmail: r.customer_email, customerPhone: r.customer_phone, whatsappOptIn: r.whatsapp_opt_in, accessContact: r.access_contact,
      ...some({ listPriceInr: r.list_price_inr }), discountInr: r.discount_inr, offer: r.offer_id === null ? null : { id: r.offer_id, label: r.offer_label, code: r.offer_code },
      ...some({ returned: moments(r.returned), paymentReview: moments(r.payment_review), paymentLink: r.payment_link_id === null ? null : { id: r.payment_link_id, url: r.payment_link_url, expiresAt: iso(r.payment_link_expires_at) } }),
    }),
  },
  {
    from: "inspection.drafts", own: { db: "inspection", table: "drafts" }, id: "job_id",
    out: (s) => [row("inspection", "drafts", "job_id", { job_id: s.id, body: s.data, version: java(s) })], back: (r) => moments(r.body) as Json,
  },
  body("inspection.checklists", "inspection", "checklists", (d, s) => ({ family: d.family, status: d.status, record_version: java(s) })),
  {
    from: "reports.drafts", own: { db: "inspection", table: "reports" }, id: "job_id",
    out: ({ data: d, ...s }) => [row("inspection", "reports", "job_id", {
      job_id: s.id, current: d.current, versions: d.versions, corrections: d.corrections ?? [], correction_waiting: d.correctionWaiting ?? false, last_correction_at: d.lastCorrectionAt ?? null, revision: d.revision ?? null,
      corrected: d.corrected ?? [], record_version: s.version - 1,
    })],
    back: (r) => moments({ current: r.current, versions: r.versions, corrections: r.corrections, correctionWaiting: r.correction_waiting, corrected: r.corrected, ...some({ lastCorrectionAt: r.last_correction_at, revision: r.revision }) }) as Json,
  },
  {
    from: "inspectors.profiles", own: { db: "inspection", table: "inspectors" }, id: "id",
    out: ({ data: d, ...s }) => [
      row("inspection", "inspectors", "id", { id: s.id, name: d.name, cities: d.cities, qualifications: d.qualifications, active: d.active, user_id: d.userId, unavailable: d.unavailable, daily_capacity: d.dailyCapacity, version: s.version - 1 }),
      row("evidence", "inspector_view", "inspector_id", { inspector_id: s.id, user_id: d.userId }),
    ],
    back: (r) => ({ id: r.id, name: r.name, cities: r.cities, qualifications: r.qualifications, active: r.active, userId: r.user_id, unavailable: r.unavailable, dailyCapacity: r.daily_capacity }),
  },
  {
    from: "payments.records", own: { db: "inspection", table: "payments" }, id: "id",
    out: ({ data: d, ...s }) => [row("inspection", "payments", "id", { id: s.id, job_id: d.jobId, kind: d.kind, amount_inr: d.amountInr, method: d.method, reference: d.reference, note: d.note, recorded_at: d.recordedAt, recorded_by: d.recordedBy })],
    back: (r) => ({ id: r.id, jobId: r.job_id, kind: r.kind, amountInr: r.amount_inr, method: r.method, reference: r.reference, note: r.note, recordedAt: iso(r.recorded_at), recordedBy: r.recorded_by }),
  },
  {
    from: "evidence.items", own: { db: "evidence", table: "evidence" }, id: "id",
    out: ({ data: d, ...s }) => [
      row("evidence", "evidence", "id", {
        id: s.id, job_id: d.jobId, checklist_item_id: d.checklistItemId, file_name: d.fileName, content_type: d.contentType, size_bytes: d.sizeBytes, sha256: d.sha256, object_key: d.objectKey, status: d.status,
        verification: d.verification, created_by: d.createdBy, created_at: d.createdAt, stored_at: d.storedAt ?? null, refusal: d.refusal ?? null, upload_id: d.uploadId ?? null, joined: d.joined ?? null,
        cleared_at: d.clearedAt ?? null, thumbnail: d.thumbnail ?? null, ai_note: d.aiNote ?? null, version: s.version,
      }),
      ...(d.status === "STORED" ? [row("inspection", "evidence_view", "id", { id: s.id, job_id: d.jobId, checklist_item_id: d.checklistItemId, file_name: d.fileName, stored_at: d.storedAt, created_by: d.createdBy, content_type: d.contentType })] : []),
    ],
    back: (r) => ({
      id: r.id, jobId: r.job_id, checklistItemId: r.checklist_item_id, fileName: r.file_name, contentType: r.content_type, sizeBytes: r.size_bytes, sha256: r.sha256, objectKey: r.object_key, status: r.status,
      verification: r.verification, createdBy: r.created_by, createdAt: iso(r.created_at), ...some({ storedAt: iso(r.stored_at), refusal: r.refusal, uploadId: r.upload_id, joined: r.joined, clearedAt: iso(r.cleared_at), thumbnail: r.thumbnail, aiNote: r.ai_note }),
    }),
  },
  {
    from: "documents.items", own: { db: "documents", table: "documents_document" }, id: "id",
    out: ({ data: d, ...s }) => [
      row("documents", "documents_document", "id", {
        id: s.id, property_id: d.propertyId, type: d.type, file_name: d.fileName, content_type: d.contentType, size_bytes: d.sizeBytes, sha256: d.sha256, object_key: d.objectKey, stored: d.stored, status: d.status,
        document_date: d.documentDate ?? null, uploaded_by: d.uploadedBy, uploaded_at: d.uploadedAt, reviewer: d.reviewer ?? null, notes: d.notes ?? [], ai_review: d.aiReview ?? null, cleared_at: d.clearedAt ?? null,
      }),
      ...(d.stored ? [row("property", "document_view", "id", { id: s.id, property_id: d.propertyId, type: d.type, status: d.status, reviewer: d.reviewer ?? null, customer_view: toPropertyDocument(d as unknown as StoredDocument), updated_at: s.updated_at })] : []),
    ],
    back: (r) => ({
      id: r.id, propertyId: r.property_id, type: r.type, fileName: r.file_name, contentType: r.content_type, sizeBytes: r.size_bytes, sha256: r.sha256, objectKey: r.object_key, stored: r.stored, status: r.status,
      documentDate: day(r.document_date), uploadedBy: r.uploaded_by, uploadedAt: iso(r.uploaded_at), reviewer: r.reviewer, notes: r.notes, ...some({ aiReview: r.ai_review, clearedAt: iso(r.cleared_at) }),
    }),
  },
  body("support.cases", "documents", "documents_supportcase", (d) => ({ customer_id: d.customerId, kind: d.kind, status: d.status, updated_at: d.updatedAt }), (d, s) =>
    d.propertyId ? [row("property", "case_view", "id", { id: s.id, property_id: d.propertyId, subject: d.subject, kind: d.kind, status: d.status, updated_at: s.updated_at })] : []),
  body("privacy.consents", "documents", "documents_consentrecord", (d) => ({ customer_id: d.customerId, recorded: d.at })),
  body("privacy.deletion_requests", "documents", "documents_deletionrequest", (d) => ({ customer_id: d.customerId, status: d.status })),
  body("platform.settings", "documents", "documents_platformsettingsrow", (_d, s) => ({ version: s.version }), (d) => {
    const policies = d.policies as Json, features = (d.features ?? {}) as Json, part = (names: string[]) => Object.fromEntries(names.filter((n) => n in d).map((n) => [n, d[n]]));
    return [
      row("inspection", "policy_view", "id", { id: 1, terms_version: policies.termsVersion, privacy_notice_version: policies.privacyNoticeVersion }),
      row("inspection", "pricing_view", "id", { id: "platform", body: part(["products", "offers", "cities", "features"]) }),
      ...((d.products ?? []) as Json[]).map((p) => row("inspection", "product_view", "name", { name: p.name, price_inr: p.priceInr, available: p.available })),
      row("property", "feature_view", "name", { name: "onlinePayments", enabled: features.onlinePayments !== false }),
      row("ai", "feature_switch", "name", { name: "assistant", enabled: features.assistant !== false }),
      ...((d.aiPrices ?? []) as Json[]).map((p) => row("ai", "ai_price", "provider,model", { provider: p.provider, model: p.model, input_per_million_inr: p.inputPerMillionInr, output_per_million_inr: p.outputPerMillionInr })),
    ];
  }),
  body("costs.library", "documents", "documents_costitem", (_d, s) => ({ version: s.version })),
  body("partners.vendors", "partners", "partners_vendor", (d, s) => ({ user_id: d.userId, approved: Boolean(d.businessVerified && d.platformApproved && !d.suspended), version: s.version })),
  body("partners.files", "partners", "partners_partnerfile", (d) => ({ vendor_id: d.vendorId, stored: d.stored, uploaded_at: d.uploadedAt, cleared_at: d.clearedAt ?? null })),
  body("partners.quote_requests", "partners", "partners_quoterequest", (d) => ({ customer_id: d.customerId, property_id: d.propertyId, design_id: d.designId ?? null }), (d, s) => [
    ...(d.invitedVendorIds as string[]).map((v) => row("partners", "partners_invitation", "request_id,vendor_id", { request_id: s.id, vendor_id: v })),
    ...(d.propertyId ? [row("property", "partner_view", "id", { id: s.id, kind: "quoteRequests", property_id: d.propertyId })] : []),
  ]),
  body("partners.quotes", "partners", "partners_quote", (d) => ({ request_id: d.requestId, vendor_id: d.vendorId, status: d.status })),
  body("partners.projects", "partners", "partners_project", (d) => ({ request_id: d.requestId, vendor_id: d.vendorId, customer_id: d.customerId, property_id: d.propertyId, status: d.status }), (d, s) =>
    d.propertyId ? [row("property", "partner_view", "id", { id: s.id, kind: "projects", property_id: d.propertyId })] : []),
  {
    from: "platform.devices", own: { db: "notifications", table: "devices" }, id: "id",
    out: ({ data: d, ...s }) => [row("notifications", "devices", "id", { id: s.id, user_id: d.userId, installation_id: d.installationId, app: d.app, body: d, version: s.version })], back: (r) => r.body as Json,
  },
  same("privacy.accounts", "account", "account.accounts"), same("privacy.archive", "account", "account.archive"),
  {
    ...same("design.designs", "design"),
    out: (s) => {
      const link = s.data.link as Json | null;
      return [row("design", "design.designs", "id", { ...s }), ...(link && s.data.state === "ACTIVE" ? [row("property", "partner_view", "id", { id: s.id, kind: "designs", property_id: link.propertyId })] : [])];
    },
  },
  same("design.versions", "design"), same("design.images", "design"), same("design.renders", "design"), same("catalog.products", "catalog"),
];

/** Copies of records that can stop having one (a file erased, a design unlinked): what the monolith no longer gives is taken out. */
export const COPIES: { db: Service; table: string }[] = [{ db: "inspection", table: "evidence_view" }, { db: "property", table: "document_view" }, { db: "property", table: "case_view" }, { db: "property", table: "partner_view" }];

/** Lists that only grow, copied by id: `from` in the monolith, the service's own table, and the columns both have. */
export const LOGS: { from: string; db: Service; table: string; columns: string[]; serial: boolean }[] = [
  { from: "platform.audit_log", db: "audit", table: "audit_log", columns: ["id", "at", "actor_id", "actor_name", "action", "entity_type", "entity_id", "before", "after", "correlation_id"], serial: false },
  { from: "intelligence.ai_requests", db: "ai", table: "ai_requests", columns: ["id", "feature", "provider", "model", "prompt_version", "input_tokens", "output_tokens", "latency_ms", "status", "property_id", "created_at"], serial: true },
];

/** The monolith's second record of a scheduled job: what the inspector's app shows. In the services it is part of the job. */
export function pinnedJob(job: Json, address: unknown, checklistId: unknown): Json {
  return { id: job.id, address, propertyId: job.propertyId, checklistId, scheduledAt: job.scheduledAt, accessContact: job.accessContact || "Operations will share access details", customerNotes: job.customerNotes, propertyTitle: job.propertyTitle };
}

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/;
/** The same content: field order, "null" against "left out", and how a moment is written do not count. */
export function sameContent(a: unknown, b: unknown): boolean {
  const x = a ?? null, y = b ?? null;
  if (x === y) return true;
  if (typeof x === "string" && typeof y === "string") return TIME.test(x) && TIME.test(y) && Date.parse(x) === Date.parse(y);
  if (typeof x !== "object" || typeof y !== "object" || !x || !y || Array.isArray(x) !== Array.isArray(y)) return false;
  if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => sameContent(v, y[i]));
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => sameContent((x as Json)[k], (y as Json)[k]));
}

/** The first place where two records differ, for the message (names of fields only, never what is in them). */
export function differsAt(a: unknown, b: unknown, path = ""): string {
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b))
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!sameContent((a as Json)[k], (b as Json)[k])) return differsAt((a as Json)[k], (b as Json)[k], path ? `${path}.${k}` : k);
  return path || "the whole record";
}
