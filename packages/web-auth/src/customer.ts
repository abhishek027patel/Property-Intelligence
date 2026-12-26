/**
 * The customer side of the Property Intelligence API, shared by the Figma and v0 frontends (AGENTS.md: share logic
 * through packages). Each app supplies its own configured client (base URL, sign-in token).
 */
import type { OwnReportCorrection, ReportCorrectionInput } from "@pi/domain/report-corrections";
import type { AssistantAnswer, MissingDocument, PropertyDocument, PropertySummary, PropertyWorkspace } from "@pi/domain/property";
import type { JobStatus, OpsJob, PaymentStatus } from "@pi/domain/operations";
import type { CaseKind, SupportCase } from "@pi/domain/support";
import type { DocumentType } from "@pi/domain/documents";
import type { ProductSetting } from "@pi/domain/settings";
import type { Quote } from "@pi/domain/pricing";
import type { ConsentPurpose, ConsentRecord, DeletionRequest, PolicyVersions } from "@pi/domain/privacy";
import { ApiError, type ApiCall } from "./api.ts";
import type { DecisionInputs, DecisionView } from "@pi/domain/decision";
import type { CorrectionInput, OwnerShareView, PassportCorrection, ShareInput } from "@pi/domain/passport-sharing";
import type { OwnerEntryInput, PassportEntry } from "@pi/domain/passport-entries";
import type { CustomerQuoteRequest, Project, ProjectAction, QuoteRequestInput } from "@pi/domain/vendors";

export type CustomerJob = {
  id: string; product: OpsJob["product"]; priceInr: number;
  /** Price before discount, the discount and the offer's label (older bookings: list = price, no discount). */
  listPriceInr: number; discountInr: number; offer: string | null;
  status: JobStatus; payment: PaymentStatus; requestedAt: string; scheduledAt: string | null; payOnline: boolean;
};
/** The price at the customer's property (city price, offer, coupon), and whether it can be booked now. */
export type BookingQuote = Quote & { cityServed: boolean; bookingsOpen: boolean };
export type MyPrivacy = {
  policies: PolicyVersions;
  purposes: Record<ConsentPurpose, { label: string; description: string; required: boolean }>;
  consents: Record<ConsentPurpose, ConsentRecord | null>;
  needsAcceptance: boolean;
  deletionRequest: DeletionRequest | null;
  /** How long a locked archive keeps what the law asks for, once deletions work that way (accounts.ts). */
  kept?: { archiveDays: number; billingYears: number };
};
export type MyProperty = PropertySummary & { createdAt: string; reportAvailable: boolean; jobs: CustomerJob[]; /** Documents still usually needed. */ missingDocuments?: MissingDocument[] };

export type IntakeInput = {
  sourceMode: "url" | "address" | "id";
  source: string;
  propertyType: string;
  intent: string;
  city?: string;
  bedrooms?: string;
  area?: string;
  consent: { authorisedToShare: true; acceptedAt: string };
};

/** Customer endpoints of the API (both customer frontends). `api` is a client from createApiClient with the customer's token. */
export function createCustomerApi(api: ApiCall) {
  return {
    myProperties: async () => (await api<MyProperty[]>("/v1/me/properties")).data,
    createProperty: async (input: IntakeInput) => (await api<PropertySummary>("/v1/properties", { method: "POST", body: input })).data,
    bookInspection: async (propertyId: string, body: { product: OpsJob["product"]; coupon?: string; notes: string; accessContact: string; preferredDates: string[]; phone?: string; whatsappOptIn: boolean; acceptPolicies?: boolean }) =>
      (await api<CustomerJob>(`/v1/properties/${encodeURIComponent(propertyId)}/inspection-requests`, { method: "POST", body })).data,
    workspace: async (propertyId: string) => (await api<PropertyWorkspace>(`/v1/properties/${encodeURIComponent(propertyId)}/workspace`)).data,
    /** Adds an owner entry to the property's Passport (shown as owner reported until staff check it). */
    passportShares: async (propertyId: string) => (await api<OwnerShareView[]>(`/v1/properties/${encodeURIComponent(propertyId)}/passport/shares`)).data,
    createPassportShare: async (propertyId: string, input: ShareInput) =>
      (await api<{ share: OwnerShareView; url: string }>(`/v1/properties/${encodeURIComponent(propertyId)}/passport/shares`, { method: "POST", body: input })).data,
    revokePassportShare: async (propertyId: string, shareId: string) =>
      (await api<OwnerShareView>(`/v1/properties/${encodeURIComponent(propertyId)}/passport/shares/${encodeURIComponent(shareId)}/revoke`, { method: "POST", body: {} })).data,
    passportCorrections: async (propertyId: string) => (await api<PassportCorrection[]>(`/v1/properties/${encodeURIComponent(propertyId)}/passport/corrections`)).data,
    requestPassportCorrection: async (propertyId: string, input: CorrectionInput) =>
      (await api<PassportCorrection>(`/v1/properties/${encodeURIComponent(propertyId)}/passport/corrections`, { method: "POST", body: input })).data,
    withdrawPassportCorrection: async (propertyId: string, correctionId: string) =>
      (await api<PassportCorrection>(`/v1/properties/${encodeURIComponent(propertyId)}/passport/corrections/${encodeURIComponent(correctionId)}/withdraw`, { method: "POST", body: {} })).data,
    /** Mistakes this customer reported in their report, with QA's answer. */
    reportCorrections: async (propertyId: string) => (await api<OwnReportCorrection[]>(`/v1/properties/${encodeURIComponent(propertyId)}/report/corrections`)).data,
    reportMistake: async (propertyId: string, input: ReportCorrectionInput) =>
      (await api<OwnReportCorrection>(`/v1/properties/${encodeURIComponent(propertyId)}/report/corrections`, { method: "POST", body: input })).data,
    decision: async (propertyId: string) => (await api<DecisionView>(`/v1/properties/${encodeURIComponent(propertyId)}/decision`)).data,
    saveDecisionInputs: async (propertyId: string, inputs: DecisionInputs) =>
      (await api<DecisionView>(`/v1/properties/${encodeURIComponent(propertyId)}/decision/inputs`, { method: "PUT", body: inputs })).data,
    addPassportEntry: async (propertyId: string, entry: OwnerEntryInput) => (await api<PassportEntry>(`/v1/properties/${encodeURIComponent(propertyId)}/passport/entries`, { method: "POST", body: entry })).data,
    withdrawPassportEntry: async (propertyId: string, entryId: string) =>
      (await api<PassportEntry>(`/v1/properties/${encodeURIComponent(propertyId)}/passport/entries/${encodeURIComponent(entryId)}/withdraw`, { method: "POST" })).data,
    /** The published report as a PDF file. */
    reportPdf: async (propertyId: string) => (await api<Blob>(`/v1/properties/${encodeURIComponent(propertyId)}/report.pdf`, { as: "blob" })).data,
    /** Online payment page for the customer's unpaid job (Razorpay). */
    paymentLink: async (jobId: string) => (await api<{ url: string }>(`/v1/me/jobs/${encodeURIComponent(jobId)}/payment-link`, { method: "POST" })).data.url,
    /** The price for a product at this property, with any offer and an optional coupon. */
    quote: async (propertyId: string, product: string, coupon?: string) => {
      const query = new URLSearchParams({ product, ...(coupon ? { coupon } : {}) });
      return (await api<BookingQuote>(`/v1/properties/${encodeURIComponent(propertyId)}/quote?${query.toString()}`)).data;
    },
    /** Products and current prices (set by the platform admin in Settings). */
    products: async () => (await api<ProductSetting[]>("/v1/products")).data,
    myCases: async () => (await api<SupportCase[]>("/v1/me/cases")).data,
    openCase: async (body: { kind: CaseKind; subject: string; text: string; jobId: string | null }) => (await api<SupportCase>("/v1/me/cases", { method: "POST", body })).data,
    replyCase: async (caseId: string, text: string) => (await api<SupportCase>(`/v1/me/cases/${encodeURIComponent(caseId)}/messages`, { method: "POST", body: { text } })).data,
    documents: async (propertyId: string) => (await api<{ documents: PropertyDocument[]; missing: MissingDocument[] }>(`/v1/properties/${encodeURIComponent(propertyId)}/documents`)).data,
    /** Upload: signed link → PUT the file → the server checks size and SHA-256. */
    uploadDocument: async (propertyId: string, type: DocumentType, file: File, documentDate: string | null) => {
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      const slot = (await api<{ documentId: string; uploadUrl: string }>(`/v1/properties/${encodeURIComponent(propertyId)}/documents/uploads`, {
        method: "POST",
        body: { type, fileName: file.name.slice(0, 200), contentType: file.type, sizeBytes: file.size, sha256, documentDate },
      })).data;
      const put = await fetch(slot.uploadUrl, { method: "PUT", headers: { "content-type": file.type }, body: file });
      if (!put.ok) throw new ApiError(put.status, `Upload failed (${put.status})`, []);
      return (await api<PropertyDocument>(`/v1/documents/${encodeURIComponent(slot.documentId)}/complete`, { method: "POST" })).data;
    },
    privacy: async () => (await api<MyPrivacy>("/v1/me/privacy")).data,
    setConsent: async (purpose: ConsentPurpose, granted: boolean) => (await api<ConsentRecord>("/v1/me/consents", { method: "POST", body: { purpose, granted } })).data,
    exportData: async () => (await api<unknown>("/v1/me/data-export", { method: "POST" })).data,
    requestDeletion: async (reason: string) => (await api<DeletionRequest>("/v1/me/deletion-request", { method: "POST", body: { reason } })).data,
    cancelDeletion: async () => (await api<DeletionRequest>("/v1/me/deletion-request/cancel", { method: "POST" })).data,
    /** Ask the property assistant. Model answers are AI-generated and marked as needing review. */
    ask: async (propertyId: string, question: string) =>
      (await api<AssistantAnswer & { isSample: boolean }>(`/v1/properties/${encodeURIComponent(propertyId)}/assistant`, { method: "POST", body: { question } })).data,
    /** Quote requests for one of the customer's properties, each with the quotes received (SSOT 37). */
    quoteRequests: async (propertyId: string) => (await api<CustomerQuoteRequest[]>(`/v1/properties/${encodeURIComponent(propertyId)}/quote-requests`)).data,
    /** Ask approved vendors for quotes. Nothing that identifies the customer goes to vendors until a quote is accepted. */
    requestQuotes: async (propertyId: string, input: QuoteRequestInput) =>
      (await api<CustomerQuoteRequest>(`/v1/properties/${encodeURIComponent(propertyId)}/quote-requests`, { method: "POST", body: input })).data,
    /** Accept one quote: the vendor then receives the customer's name and booking contact, and a project starts. */
    acceptQuote: async (requestId: string, quoteId: string) => (await api<Project>(`/v1/quote-requests/${encodeURIComponent(requestId)}/accept`, { method: "POST", body: { quoteId } })).data,
    closeQuoteRequest: async (requestId: string, reason: string) =>
      (await api<CustomerQuoteRequest>(`/v1/quote-requests/${encodeURIComponent(requestId)}/close`, { method: "POST", body: { reason } })).data,
    myProjects: async () => (await api<Project[]>("/v1/me/projects")).data,
    projectAction: async (projectId: string, action: ProjectAction) =>
      (await api<Project>(`/v1/projects/${encodeURIComponent(projectId)}/actions`, { method: "POST", body: action })).data,
    /**
     * A protected file (evidence photo or video, or a vendor's invoice or completion file) by its API path.
     * `thumb` asks for an evidence photo's small version (the full file when there is none).
     */
    file: async (path: string, variant: "full" | "thumb" = "full") => {
      if (!/^\/v1\/(evidence|partner-files)\/[\w-]+\/content$/.test(path)) throw new ApiError(400, "Invalid file path", []);
      return (await api<Blob>(variant === "thumb" && path.startsWith("/v1/evidence/") ? `${path}?variant=thumb` : path, { as: "blob" })).data;
    },
  };
}

export type CustomerApi = ReturnType<typeof createCustomerApi>;

/**
 * Quotes for every product at a property (a coupon, if given, only for `couponFor`). A product that cannot be
 * quoted is left out; the booking form then shows its base price.
 */
export async function quoteAll(customer: CustomerApi, propertyId: string, products: string[], coupon?: { code: string; couponFor: string }): Promise<Record<string, BookingQuote>> {
  const entries = await Promise.all(products.map(async (name) => {
    try {
      return [name, await customer.quote(propertyId, name, coupon && coupon.couponFor === name ? coupon.code : undefined)] as const;
    } catch {
      return null;
    }
  }));
  return Object.fromEntries(entries.filter((e): e is readonly [string, BookingQuote] => e !== null));
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return [e.message, ...e.problems.slice(0, 3)].join(" ");
  return "Something went wrong. Please try again.";
}
