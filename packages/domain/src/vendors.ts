/**
 * Vendors (SSOT 37 Vendor Portal, A.22 Vendor / Partner domain, 14 cost loop, 137 neutrality).
 *
 * A vendor signs up, staff check them, and approved vendors receive quote requests ("leads") that customers start
 * from a finding in their report. The customer compares quotes against the platform estimate and picks one; only then
 * does the vendor see the customer's name and contact. The chosen quote becomes a project with milestones, invoices,
 * completion evidence and a warranty, and a completed project the customer confirms joins the property's Passport.
 *
 * Rules that must never blur:
 * - The five vendor states (A.22) are separate facts, never one score: Registered, Verified (business checked),
 *   Professionally licensed (per category), Platform approved, Historically verified (a track record of completions
 *   customers confirmed).
 * - Platform estimate, vendor quote and actual cost are different things (SSOT 14). A quote is the vendor's price, an
 *   actual cost is what the customer says they paid.
 * - The platform is neutral (SSOT 137.10): every eligible vendor has the same chance of a lead; no paid ranking.
 * - The platform does not take payments or act as the contractor (SSOT 6, "do not become a contractor").
 */
import type { DeletionPlan } from "./privacy.ts";
import type { PassportEvent, SystemName } from "./property.ts";
import type { InrRange } from "./trust.ts";

/* ---------------- Categories ---------------- */

export const SERVICE_CATEGORIES = [
  "Waterproofing",
  "Electrical",
  "Plumbing",
  "Civil and structural repair",
  "Painting",
  "Carpentry",
  "Pest control",
  "Interior works",
] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

/** Categories where a vendor must hold a professional licence to receive leads (electrical work needs a licensed contractor). */
export const LICENSED_CATEGORIES: readonly ServiceCategory[] = ["Electrical"];

/** Which trades usually fix a finding in each system; the customer picks one when asking for quotes. */
export const CATEGORIES_FOR_SYSTEM: Record<SystemName, readonly ServiceCategory[]> = {
  Structure: ["Civil and structural repair", "Waterproofing"],
  Electrical: ["Electrical"],
  Plumbing: ["Plumbing", "Waterproofing"],
  Interior: ["Painting", "Carpentry", "Interior works", "Pest control"],
  Exterior: ["Waterproofing", "Painting", "Civil and structural repair"],
  Documents: [],
};

/* ---------------- Vendor profile and the five states ---------------- */

/** A staff check: who, when and what they looked at. */
export type Check = { at: string; by: string; note: string };

export type LicenceCheck = Check & { category: ServiceCategory; number: string; authority: string; expiresOn: string | null };

export const VENDOR_DOCUMENT_KINDS = ["GST certificate", "Trade licence", "Professional licence", "Insurance", "Other"] as const;
export type VendorDocumentKind = (typeof VENDOR_DOCUMENT_KINDS)[number];

export type VendorProfileInput = {
  businessName: string;
  contactName: string;
  phone: string; // E.164, +91…
  /** GST identification number of the business (a business registration, not a personal id). Optional for small trades. */
  gstin: string | null;
  categories: ServiceCategory[];
  cities: string[];
  yearsInBusiness: number | null;
  about: string;
};

export type Vendor = VendorProfileInput & {
  id: string;
  /** Sign-in subject in the partner realm. */
  userId: string;
  email: string | null;
  createdAt: string;
  updatedAt: string;
  /** Files the vendor uploaded for checks (ids of partner files). */
  documents: { fileId: string; kind: VendorDocumentKind; fileName: string; uploadedAt: string }[];
  businessVerified: Check | null;
  licences: LicenceCheck[];
  platformApproved: Check | null;
  suspended: (Check & { reason: string }) | null;
  /** Nobody has signed in for a long time (accounts.ts): no new leads until somebody does. */
  dormantSince?: string | null;
  /** The account was deleted; what is left names nobody. */
  deletedAt?: string;
};

export const HISTORY_THRESHOLD = 3;

export type VendorStates = {
  registered: { yes: true; since: string };
  verified: { yes: boolean; check: Check | null };
  licensed: { categories: ServiceCategory[]; expired: ServiceCategory[] };
  platformApproved: { yes: boolean; check: Check | null; suspended: boolean };
  historicallyVerified: { yes: boolean; confirmedCompletions: number; needed: number };
};

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PHONE = /^\+91[6-9]\d{9}$/;

export function vendorProfileProblems(input: VendorProfileInput): string[] {
  const problems: string[] = [];
  if (input.businessName.trim().length < 3) problems.push("Give the business name.");
  if (input.contactName.trim().length < 2) problems.push("Give a contact person's name.");
  if (!PHONE.test(input.phone)) problems.push("Give an Indian mobile number, like +91 98765 43210.");
  if (input.gstin !== null && !GSTIN.test(input.gstin)) problems.push("The GSTIN does not look right (15 characters, e.g. 23ABCDE1234F1Z5).");
  if (input.categories.length === 0) problems.push("Choose at least one kind of work.");
  if (input.categories.some((c) => !SERVICE_CATEGORIES.includes(c))) problems.push("Choose kinds of work from the list.");
  if (input.cities.length === 0) problems.push("Choose at least one city you work in.");
  if (input.yearsInBusiness !== null && (!Number.isInteger(input.yearsInBusiness) || input.yearsInBusiness < 0 || input.yearsInBusiness > 100)) problems.push("Years in business must be a whole number.");
  if (input.about.length > 1000) problems.push("Keep the description under 1,000 characters.");
  return problems;
}

/** The five states, each on its own (A.22). `confirmedCompletions` = projects whose completion the customer confirmed. */
export function vendorStates(vendor: Vendor, confirmedCompletions: number, today: string): VendorStates {
  const current = vendor.licences.filter((l) => !l.expiresOn || l.expiresOn >= today);
  return {
    registered: { yes: true, since: vendor.createdAt },
    verified: { yes: vendor.businessVerified !== null, check: vendor.businessVerified },
    licensed: { categories: [...new Set(current.map((l) => l.category))], expired: [...new Set(vendor.licences.filter((l) => !current.includes(l)).map((l) => l.category))] },
    platformApproved: { yes: vendor.platformApproved !== null && vendor.suspended === null, check: vendor.platformApproved, suspended: vendor.suspended !== null },
    historicallyVerified: { yes: confirmedCompletions >= HISTORY_THRESHOLD, confirmedCompletions, needed: HISTORY_THRESHOLD },
  };
}

export const VENDOR_STATE_LABELS = {
  registered: "Registered",
  verified: "Verified",
  licensed: "Professionally licensed",
  platformApproved: "Platform approved",
  historicallyVerified: "Historically verified",
} as const;

/** Why this vendor cannot receive a lead for this category and city (empty = eligible). */
export function leadEligibilityProblems(vendor: Vendor, category: ServiceCategory, city: string, today: string): string[] {
  const problems: string[] = [];
  if (vendor.suspended) problems.push("Suspended.");
  if (vendor.dormantSince || vendor.deletedAt) problems.push("The account is not in use.");
  if (!vendor.businessVerified) problems.push("Business not verified yet.");
  if (!vendor.platformApproved) problems.push("Not approved yet.");
  if (!vendor.categories.includes(category)) problems.push(`Does not offer ${category}.`);
  if (!vendor.cities.some((c) => c.toLowerCase() === city.toLowerCase())) problems.push(`Does not work in ${city}.`);
  if (LICENSED_CATEGORIES.includes(category) && !vendor.licences.some((l) => l.category === category && (!l.expiresOn || l.expiresOn >= today))) {
    problems.push(`${category} needs a current professional licence.`);
  }
  return problems;
}

/** What staff may decide about a vendor, and why not. */
export type VendorDecision =
  | { type: "VERIFY_BUSINESS"; note: string }
  | { type: "ADD_LICENCE"; category: ServiceCategory; number: string; authority: string; expiresOn: string | null; note: string }
  | { type: "APPROVE"; note: string }
  | { type: "SUSPEND"; reason: string }
  | { type: "REINSTATE"; note: string };

export function vendorDecisionProblem(vendor: Vendor, decision: VendorDecision, today: string): string | null {
  const noteOf = decision.type === "SUSPEND" ? decision.reason : decision.note;
  if (noteOf.trim().length < 5) return "Say what you checked or why.";
  switch (decision.type) {
    case "VERIFY_BUSINESS":
      return vendor.documents.length === 0 ? "Check the business against an uploaded document (GST certificate or trade licence) first." : null;
    case "ADD_LICENCE":
      if (!vendor.categories.includes(decision.category)) return `The vendor does not offer ${decision.category}.`;
      if (decision.number.trim().length < 3 || decision.authority.trim().length < 3) return "Give the licence number and the authority that issued it.";
      if (decision.expiresOn && decision.expiresOn < today) return "That licence has expired.";
      return vendor.documents.some((d) => d.kind === "Professional licence" || d.kind === "Trade licence") ? null : "Check the licence against an uploaded licence document first.";
    case "APPROVE":
      if (!vendor.businessVerified) return "Verify the business before approving.";
      if (vendor.platformApproved && !vendor.suspended) return "Already approved.";
      return null;
    case "SUSPEND":
      return vendor.suspended ? "Already suspended." : null;
    case "REINSTATE":
      return vendor.suspended ? null : "Not suspended.";
  }
}

export function applyVendorDecision(vendor: Vendor, decision: VendorDecision, by: string, at: string): Vendor {
  const check = (note: string): Check => ({ at, by, note: note.trim() });
  switch (decision.type) {
    case "VERIFY_BUSINESS":
      return { ...vendor, businessVerified: check(decision.note), updatedAt: at };
    case "ADD_LICENCE":
      return {
        ...vendor,
        licences: [...vendor.licences.filter((l) => l.category !== decision.category), { ...check(decision.note), category: decision.category, number: decision.number.trim(), authority: decision.authority.trim(), expiresOn: decision.expiresOn }],
        updatedAt: at,
      };
    case "APPROVE":
      return { ...vendor, platformApproved: check(decision.note), suspended: null, updatedAt: at };
    case "SUSPEND":
      return { ...vendor, suspended: { ...check(decision.reason), reason: decision.reason.trim() }, updatedAt: at };
    case "REINSTATE":
      return { ...vendor, suspended: null, updatedAt: at };
  }
}

/* ---------------- Quote requests (leads) ---------------- */

export const LEAD_DAYS = 14;
export const MAX_INVITED = 5;
export const MAX_SHARED_PHOTOS = 6;

export type QuoteRequestStatus = "OPEN" | "ACCEPTED" | "CLOSED" | "EXPIRED";

/** One part of a design as a maker needs it: what, how many, how big. Never the floor plan. */
export type SharedPart = {
  name: string;
  quantity: number;
  unit: "piece" | "sq ft";
  size: { width: number; depth: number; height: number } | null;
  finish: string | null;
  rooms: string[];
  note: string | null;
};
/** The parts a request asks for, copied from one version of a design, so later changes do not alter what was quoted. */
export type DesignScope = { designId: string; version: number; /** Sizes are not all measured. */ approximate: boolean; parts: SharedPart[] };

export type QuoteRequest = {
  id: string;
  /** Null for a design that is not linked to a property. */
  propertyId: string | null;
  /** Never shown to vendors until the customer accepts a quote. */
  customerId: string;
  /** Where to write that a quote came in: a customer of the Design Studio may have no booking with an address. */
  customerEmail?: string | null;
  startedBy: "customer" | "staff";
  findingId: string | null;
  /** The design this request came from, and its parts (SSOT 137.10); both absent for a finding. */
  designId?: string | null;
  design?: DesignScope | null;
  category: ServiceCategory;
  city: string;
  propertyType: string;
  title: string;
  /** What needs doing, in the customer's or report's words (no names, phone numbers or addresses). */
  scope: string;
  /** Evidence photos from the report the customer chose to share with vendors. */
  sharedEvidence: { id: string; label: string }[];
  /** The platform estimate for comparison, never presented to vendors as a price to match. */
  estimate: InrRange | null;
  estimateBasis: string | null;
  consentAt: string;
  invitedVendorIds: string[];
  status: QuoteRequestStatus;
  createdAt: string;
  expiresAt: string;
  acceptedQuoteId: string | null;
  closedReason: string | null;
};

/** What a vendor sees of a lead: no customer id, and the estimate is left out so quotes are the vendor's own price. */
export type Lead = Omit<QuoteRequest, "customerId" | "customerEmail" | "estimate" | "estimateBasis" | "invitedVendorIds" | "consentAt" | "design" | "designId"> & { design: Omit<DesignScope, "designId" | "version"> | null };

export function leadView(request: QuoteRequest): Lead {
  const { customerId: _c, customerEmail: _m, estimate: _e, estimateBasis: _b, invitedVendorIds: _i, consentAt: _a, designId: _d, design, ...lead } = request;
  return { ...lead, design: design ? { approximate: design.approximate, parts: design.parts } : null };
}

export type QuoteRequestInput = { findingId: string | null; category: ServiceCategory; title: string; scope: string; sharedEvidenceIds: string[]; consent: boolean };

/**
 * True when text holds something like a phone number (10+ digits once spaces and dashes are removed) or an e-mail
 * address. Linear checks only: no backtracking pattern runs on what people type.
 */
export function looksLikeContact(text: string): boolean {
  if (/\d{10,}/.test(text.replace(/[\s-]/g, ""))) return true;
  return text.split(/\s+/).some((word) => {
    const at = word.indexOf("@");
    const dot = word.indexOf(".", at + 2);
    return at > 0 && dot > at + 1 && dot < word.length - 1;
  });
}

export function quoteRequestProblems(input: QuoteRequestInput, allowedEvidenceIds: string[]): string[] {
  const problems: string[] = [];
  if (!input.consent) problems.push("Agree to share the work description, the city, the property type and the chosen photos with up to five vendors.");
  if (!SERVICE_CATEGORIES.includes(input.category)) problems.push("Choose the kind of work.");
  if (input.title.trim().length < 5) problems.push("Give the work a short title.");
  if (input.scope.trim().length < 20) problems.push("Describe the work in a sentence or two so vendors can price it.");
  if (input.scope.length > 2000) problems.push("Keep the description under 2,000 characters.");
  if (looksLikeContact(input.scope) || looksLikeContact(input.title)) problems.push("Leave out phone numbers and e-mail addresses: vendors get your contact only when you accept a quote.");
  if (input.sharedEvidenceIds.length > MAX_SHARED_PHOTOS) problems.push(`Share at most ${MAX_SHARED_PHOTOS} photos.`);
  if (input.sharedEvidenceIds.some((id) => !allowedEvidenceIds.includes(id))) problems.push("Share only photos from this finding.");
  return problems;
}

/** FNV-1a, so the order is the same on every run without favouring anyone. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Up to five eligible vendors for a request. Neutral (SSOT 137.10): no paid placement and no rating order; each
 * request shuffles eligible vendors by a hash of its own id, so over many requests every eligible vendor has the
 * same chance.
 */
export function matchVendors(vendors: Vendor[], request: Pick<QuoteRequest, "id" | "category" | "city">, today: string, max = MAX_INVITED): Vendor[] {
  return vendors
    .filter((v) => leadEligibilityProblems(v, request.category, request.city, today).length === 0)
    .sort((a, b) => hash(`${request.id}:${a.id}`) - hash(`${request.id}:${b.id}`) || a.id.localeCompare(b.id))
    .slice(0, max);
}

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * 86_400_000).toISOString();
}

/** A request past its date is expired whatever its stored status says. */
export function requestStatus(request: QuoteRequest, now: string): QuoteRequestStatus {
  return request.status === "OPEN" && request.expiresAt < now ? "EXPIRED" : request.status;
}

/* ---------------- Quotes ---------------- */

export type QuoteStatus = "SUBMITTED" | "WITHDRAWN" | "ACCEPTED" | "DECLINED" | "EXPIRED";

export type QuoteInput = {
  lines: { description: string; amountInr: number }[];
  gstIncluded: boolean;
  validUntil: string; // ISO date
  startWithinDays: number;
  durationDays: number;
  warrantyMonths: number;
  warrantyTerms: string;
  notes: string;
};

export type Quote = QuoteInput & {
  id: string;
  requestId: string;
  vendorId: string;
  vendorName: string;
  /** 1 for the first quote; a revised quote replaces the earlier one with the next number. */
  version: number;
  totalInr: number;
  status: QuoteStatus;
  submittedAt: string;
  decidedAt: string | null;
};

export const quoteTotal = (lines: QuoteInput["lines"]) => lines.reduce((n, l) => n + l.amountInr, 0);

export function quoteProblems(input: QuoteInput, today: string): string[] {
  const problems: string[] = [];
  if (input.lines.length === 0) problems.push("Add at least one line with what you will do and its price.");
  if (input.lines.length > 20) problems.push("Use at most 20 lines.");
  if (input.lines.some((l) => l.description.trim().length < 3)) problems.push("Describe each line.");
  if (input.lines.some((l) => !Number.isInteger(l.amountInr) || l.amountInr <= 0)) problems.push("Each line needs a price in whole rupees.");
  const total = quoteTotal(input.lines);
  if (total > 5_00_00_000) problems.push("The total looks too high; check the amounts.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.validUntil) || input.validUntil < today) problems.push("The quote must be valid until today or later.");
  else if (input.validUntil > addDays(`${today}T00:00:00Z`, 90).slice(0, 10)) problems.push("A quote can be valid for at most 90 days.");
  if (!Number.isInteger(input.startWithinDays) || input.startWithinDays < 0 || input.startWithinDays > 180) problems.push("Say within how many days you can start (0–180).");
  if (!Number.isInteger(input.durationDays) || input.durationDays < 1 || input.durationDays > 365) problems.push("Say how many days the work takes (1–365).");
  if (!Number.isInteger(input.warrantyMonths) || input.warrantyMonths < 0 || input.warrantyMonths > 120) problems.push("Warranty must be 0–120 months.");
  if (input.warrantyMonths > 0 && input.warrantyTerms.trim().length < 10) problems.push("Say what the warranty covers.");
  if (looksLikeContact(input.notes) || input.lines.some((l) => looksLikeContact(l.description))) problems.push("Leave out phone numbers and e-mail addresses; the customer's choice shares contacts both ways.");
  return problems;
}

/** Why this vendor may not take on work now, or null. Checked at every step, not only when a request is sent out. */
export function standingProblem(vendor: Vendor, category: ServiceCategory, today: string): string | null {
  if (vendor.suspended) return "Your account is suspended.";
  if (!vendor.businessVerified || !vendor.platformApproved) return "Your business is not approved.";
  if (LICENSED_CATEGORIES.includes(category) && !vendor.licences.some((l) => l.category === category && (!l.expiresOn || l.expiresOn >= today))) return `${category} needs a current professional licence.`;
  return null;
}

/** Why this vendor cannot quote on this request now, or null. */
export function canQuoteProblem(request: QuoteRequest, vendor: Vendor, now: string, today: string): string | null {
  if (!request.invitedVendorIds.includes(vendor.id)) return "This request was not sent to you.";
  const standing = standingProblem(vendor, request.category, today);
  if (standing) return standing;
  const status = requestStatus(request, now);
  if (status !== "OPEN") return status === "EXPIRED" ? "This request has expired." : "This request is no longer open.";
  return null;
}

/** Where a quote sits against the platform estimate (for the customer; a quote outside the range is not wrong). */
export function againstEstimate(totalInr: number, estimate: InrRange | null): "below" | "within" | "above" | null {
  if (!estimate) return null;
  if (totalInr < estimate.min) return "below";
  if (totalInr > estimate.max) return "above";
  return "within";
}

/** The customer accepts one quote: it is accepted, every other live quote declined, the request closed as accepted. */
export function acceptProblem(request: QuoteRequest, quote: Quote, vendor: Vendor | null, now: string, today: string): string | null {
  if (quote.requestId !== request.id) return "That quote is for another request.";
  if (requestStatus(request, now) !== "OPEN") return "This request is no longer open.";
  if (quote.status !== "SUBMITTED") return "Only a current quote can be accepted.";
  if (quote.validUntil < today) return "This quote has expired; ask the vendor to send a new one.";
  if (!vendor || standingProblem(vendor, request.category, today)) return `${quote.vendorName} cannot take on work through us right now. Please choose another quote.`;
  return null;
}

/* ---------------- Projects ---------------- */

export type ProjectStatus = "AGREED" | "IN_PROGRESS" | "COMPLETED" | "COMPLETION_CONFIRMED" | "DISPUTED" | "CANCELLED";

export type Milestone = { id: string; title: string; amountInr: number; dueOn: string; status: "PLANNED" | "DONE" | "CONFIRMED" };

export type Invoice = {
  id: string;
  number: string;
  milestoneId: string | null;
  amountInr: number;
  gstInr: number;
  issuedOn: string;
  fileId: string | null;
  /** Payment happens outside the platform; the customer records it. */
  status: "ISSUED" | "PAID" | "DISPUTED";
  paidOn: string | null;
};

export type CompletionFile = { fileId: string; fileName: string; note: string; uploadedAt: string };

export type Warranty = { months: number; terms: string; startsOn: string; endsOn: string };

export type ContactShare = { name: string; phone: string | null; email: string | null; sharedAt: string };

export type ProjectEvent = { at: string; by: string; action: string };

export type Project = {
  id: string;
  requestId: string;
  quoteId: string;
  vendorId: string;
  vendorName: string;
  customerId: string;
  /** Null when the work came from a design without a property; it then has no Passport to join. */
  propertyId: string | null;
  title: string;
  category: ServiceCategory;
  /** The accepted quote's total: the agreed price, not an actual cost. */
  contractInr: number;
  /** Whether that total already has the GST in it. Projects from before this was kept say nothing: then it is on top. */
  gstIncluded?: boolean;
  warrantyMonths: number;
  warrantyTerms: string;
  status: ProjectStatus;
  milestones: Milestone[];
  invoices: Invoice[];
  completion: CompletionFile[];
  completionNote: string;
  /** Shared with the vendor when the customer accepted the quote. */
  customerContact: ContactShare;
  warranty: Warranty | null;
  disputeReason: string | null;
  passportEntryId: string | null;
  createdAt: string;
  history: ProjectEvent[];
};

export type ProjectAction =
  | { type: "SET_MILESTONES"; milestones: { title: string; amountInr: number; dueOn: string }[] }
  | { type: "START" }
  | { type: "MILESTONE_DONE"; milestoneId: string }
  | { type: "CONFIRM_MILESTONE"; milestoneId: string }
  | { type: "ADD_INVOICE"; number: string; milestoneId: string | null; amountInr: number; gstInr: number; issuedOn: string; fileId: string | null }
  | { type: "MARK_INVOICE_PAID"; invoiceId: string; paidOn: string }
  | { type: "DISPUTE_INVOICE"; invoiceId: string; reason: string }
  | { type: "ADD_COMPLETION_FILE"; fileId: string; fileName: string; note: string }
  | { type: "MARK_COMPLETED"; note: string }
  | { type: "CONFIRM_COMPLETION" }
  | { type: "DISPUTE"; reason: string }
  | { type: "RESOLVE_DISPUTE"; outcome: "CONTINUE" | "CONFIRM_COMPLETION" | "CANCEL"; note: string }
  | { type: "CANCEL"; reason: string };

export type ProjectActor = "vendor" | "customer" | "staff";

/** Who may take each action. */
export const PROJECT_ACTION_ACTORS: Record<ProjectAction["type"], readonly ProjectActor[]> = {
  SET_MILESTONES: ["vendor"],
  START: ["vendor"],
  MILESTONE_DONE: ["vendor"],
  CONFIRM_MILESTONE: ["customer"],
  ADD_INVOICE: ["vendor"],
  MARK_INVOICE_PAID: ["customer"],
  DISPUTE_INVOICE: ["customer"],
  ADD_COMPLETION_FILE: ["vendor"],
  MARK_COMPLETED: ["vendor"],
  CONFIRM_COMPLETION: ["customer", "staff"],
  DISPUTE: ["customer"],
  RESOLVE_DISPUTE: ["staff"],
  CANCEL: ["customer", "vendor"],
};

/** What an invoice takes from the agreed price: with its GST when the price has the GST in it. */
const ofPrice = (p: Pick<Project, "gstIncluded">, i: { amountInr: number; gstInr: number }) => i.amountInr + (p.gstIncluded ? i.gstInr : 0);
export const gstWords = (p: Pick<Project, "gstIncluded">) => (p.gstIncluded ? "including GST" : "before GST");
export const invoicedInr = (p: Project) => p.invoices.filter((i) => i.status !== "DISPUTED").reduce((n, i) => n + ofPrice(p, i), 0);

/** What the customer recorded as paid (amount plus GST): an actual cost as reported, never an estimate. */
export const actualCostInr = (p: Project) => {
  const paid = p.invoices.filter((i) => i.status === "PAID");
  return paid.length ? paid.reduce((n, i) => n + i.amountInr + i.gstInr, 0) : null;
};

const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

/** Why this action cannot happen now, or null. `today` is an ISO date. */
export function projectActionProblem(p: Project, action: ProjectAction, actor: ProjectActor, today: string): string | null {
  if (!PROJECT_ACTION_ACTORS[action.type].includes(actor)) return "Not allowed for you.";
  const milestone = (id: string) => p.milestones.find((m) => m.id === id);
  const invoice = (id: string) => p.invoices.find((i) => i.id === id);
  switch (action.type) {
    case "SET_MILESTONES": {
      if (p.status !== "AGREED") return "Milestones can be changed only before work starts.";
      const ms = action.milestones;
      if (ms.length < 1 || ms.length > 12) return "Use 1 to 12 milestones.";
      if (ms.some((m) => m.title.trim().length < 3)) return "Name each milestone.";
      if (ms.some((m) => !Number.isInteger(m.amountInr) || m.amountInr <= 0)) return "Each milestone needs an amount in whole rupees.";
      if (ms.some((m) => !isDate(m.dueOn))) return "Give each milestone a due date.";
      const sum = ms.reduce((n, m) => n + m.amountInr, 0);
      if (sum !== p.contractInr) return `Milestones must add up to the agreed price, ₹${p.contractInr.toLocaleString("en-IN")} (now ₹${sum.toLocaleString("en-IN")}).`;
      return null;
    }
    case "START":
      if (p.status !== "AGREED") return "Work has already started or ended.";
      return p.milestones.length ? null : "Set the milestones first, so the customer can see the payment plan.";
    case "MILESTONE_DONE": {
      if (p.status !== "IN_PROGRESS") return "Work is not in progress.";
      const m = milestone(action.milestoneId);
      return !m ? "Unknown milestone." : m.status !== "PLANNED" ? "Already marked done." : null;
    }
    case "CONFIRM_MILESTONE": {
      const m = milestone(action.milestoneId);
      return !m ? "Unknown milestone." : m.status !== "DONE" ? "The vendor has not marked this milestone done." : null;
    }
    case "ADD_INVOICE": {
      if (p.status !== "IN_PROGRESS" && p.status !== "COMPLETED" && p.status !== "COMPLETION_CONFIRMED") return "Invoices can be added once work has started.";
      if (action.number.trim().length < 1 || action.number.length > 40) return "Give the invoice number.";
      if (!Number.isInteger(action.amountInr) || action.amountInr <= 0) return "Give the amount in whole rupees.";
      if (!Number.isInteger(action.gstInr) || action.gstInr < 0 || action.gstInr > action.amountInr * 0.28) return "GST must be between 0 and 28% of the amount.";
      if (!isDate(action.issuedOn) || action.issuedOn > today) return "Give the invoice date (not in the future).";
      if (p.invoices.some((i) => i.number.trim().toLowerCase() === action.number.trim().toLowerCase())) return "An invoice with that number is already recorded.";
      if (action.milestoneId) {
        if (!milestone(action.milestoneId)) return "Unknown milestone.";
        if (p.invoices.some((i) => i.milestoneId === action.milestoneId && i.status !== "DISPUTED")) return "This milestone is already invoiced.";
      }
      if (invoicedInr(p) + ofPrice(p, action) > p.contractInr) return `Invoices cannot exceed the agreed price, ₹${p.contractInr.toLocaleString("en-IN")} ${gstWords(p)}.`;
      return null;
    }
    case "MARK_INVOICE_PAID": {
      const i = invoice(action.invoiceId);
      if (!i) return "Unknown invoice.";
      if (i.status !== "ISSUED") return "Only an open invoice can be marked paid.";
      return isDate(action.paidOn) && action.paidOn <= today && action.paidOn >= i.issuedOn ? null : "Give the date you paid (on or after the invoice date, not in the future).";
    }
    case "DISPUTE_INVOICE": {
      const i = invoice(action.invoiceId);
      if (!i) return "Unknown invoice.";
      if (i.status !== "ISSUED") return "Only an open invoice can be disputed.";
      return action.reason.trim().length < 10 ? "Say what is wrong with the invoice." : null;
    }
    case "ADD_COMPLETION_FILE":
      if (p.status !== "IN_PROGRESS" && p.status !== "COMPLETED") return "Completion photos and documents can be added while work is in progress or awaiting confirmation.";
      return p.completion.length >= 20 ? "At most 20 completion files." : null;
    case "MARK_COMPLETED":
      if (p.status !== "IN_PROGRESS") return "Work is not in progress.";
      if (p.milestones.some((m) => m.status === "PLANNED")) return "Mark every milestone done first.";
      if (p.completion.length === 0) return "Add at least one completion photo or document, so the customer can check the work.";
      return action.note.trim().length < 10 ? "Say what was done." : null;
    case "CONFIRM_COMPLETION":
      return p.status === "COMPLETED" ? null : "The vendor has not marked the work completed.";
    case "DISPUTE":
      if (p.status !== "IN_PROGRESS" && p.status !== "COMPLETED") return "Only work in progress or awaiting confirmation can be disputed.";
      return action.reason.trim().length < 10 ? "Say what is wrong." : null;
    case "RESOLVE_DISPUTE":
      if (p.status !== "DISPUTED") return "There is no open dispute.";
      if (action.outcome === "CONFIRM_COMPLETION" && p.completion.length === 0) return "There is no completion evidence to confirm.";
      return action.note.trim().length < 10 ? "Record how it was resolved." : null;
    case "CANCEL":
      if (p.status !== "AGREED") return "A project can be cancelled only before work starts; after that, raise a dispute.";
      return action.reason.trim().length < 5 ? "Say why." : null;
  }
}

function withWarranty(p: Project, today: string): Project {
  if (p.warrantyMonths <= 0) return { ...p, warranty: null };
  const start = new Date(`${today}T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + p.warrantyMonths);
  return { ...p, warranty: { months: p.warrantyMonths, terms: p.warrantyTerms, startsOn: today, endsOn: end.toISOString().slice(0, 10) } };
}

/** The date in India at this moment: work confirmed at 2 in the morning is confirmed that day, not the day before (UTC). */
const dayInIndia = (at: string) => new Date(Date.parse(at) + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** Applies an action that `projectActionProblem` allowed. `newId` makes ids for milestones and invoices. */
export function applyProjectAction(p: Project, action: ProjectAction, by: string, at: string, newId: () => string): Project {
  const today = dayInIndia(at);
  const log = (q: Project, what: string): Project => ({ ...q, history: [...q.history, { at, by, action: what }] });
  switch (action.type) {
    case "SET_MILESTONES":
      return log({ ...p, milestones: action.milestones.map((m) => ({ id: newId(), title: m.title.trim(), amountInr: m.amountInr, dueOn: m.dueOn, status: "PLANNED" })) }, "Milestones set");
    case "START":
      return log({ ...p, status: "IN_PROGRESS" }, "Work started");
    case "MILESTONE_DONE":
      return log({ ...p, milestones: p.milestones.map((m) => (m.id === action.milestoneId ? { ...m, status: "DONE" } : m)) }, "Milestone marked done");
    case "CONFIRM_MILESTONE":
      return log({ ...p, milestones: p.milestones.map((m) => (m.id === action.milestoneId ? { ...m, status: "CONFIRMED" } : m)) }, "Milestone confirmed by the customer");
    case "ADD_INVOICE":
      return log(
        { ...p, invoices: [...p.invoices, { id: newId(), number: action.number.trim(), milestoneId: action.milestoneId, amountInr: action.amountInr, gstInr: action.gstInr, issuedOn: action.issuedOn, fileId: action.fileId, status: "ISSUED", paidOn: null }] },
        `Invoice ${action.number.trim()} added`,
      );
    case "MARK_INVOICE_PAID":
      return log({ ...p, invoices: p.invoices.map((i) => (i.id === action.invoiceId ? { ...i, status: "PAID", paidOn: action.paidOn } : i)) }, "Invoice marked paid by the customer");
    case "DISPUTE_INVOICE":
      return log({ ...p, invoices: p.invoices.map((i) => (i.id === action.invoiceId ? { ...i, status: "DISPUTED" } : i)) }, `Invoice disputed: ${action.reason.trim()}`);
    case "ADD_COMPLETION_FILE":
      return log({ ...p, completion: [...p.completion, { fileId: action.fileId, fileName: action.fileName, note: action.note.trim(), uploadedAt: at }] }, "Completion file added");
    case "MARK_COMPLETED":
      return log({ ...p, status: "COMPLETED", completionNote: action.note.trim() }, "Work marked completed by the vendor");
    case "CONFIRM_COMPLETION":
      return log(withWarranty({ ...p, status: "COMPLETION_CONFIRMED" }, today), "Completion confirmed");
    case "DISPUTE":
      return log({ ...p, status: "DISPUTED", disputeReason: action.reason.trim() }, "Disputed by the customer");
    case "RESOLVE_DISPUTE": {
      const next: Project =
        action.outcome === "CONTINUE" ? { ...p, status: "IN_PROGRESS" } : action.outcome === "CANCEL" ? { ...p, status: "CANCELLED" } : withWarranty({ ...p, status: "COMPLETION_CONFIRMED" }, today);
      return log({ ...next, disputeReason: null }, `Dispute resolved (${action.outcome.toLowerCase().replace(/_/g, " ")}): ${action.note.trim()}`);
    }
    case "CANCEL":
      return log({ ...p, status: "CANCELLED" }, `Cancelled: ${action.reason.trim()}`);
  }
}

/** A confirmed project as a Passport event: the work, who did it, what the customer recorded as paid, the warranty. */
export function projectToPassportEvent(p: Project): PassportEvent {
  const confirmed = [...p.history].reverse().find((h) => h.action === "Completion confirmed" || h.action.startsWith("Dispute resolved (confirm"));
  return {
    id: `PP-${p.id}`,
    date: dayInIndia(confirmed?.at ?? p.createdAt),
    title: p.title,
    kind: p.category === "Interior works" || p.category === "Carpentry" ? "Renovation" : "Repair",
    // The owner confirmed the work and the vendor's completion photos are attached, but no staff member or inspector
    // has checked it: owner reported, never "document recorded" or "professionally verified".
    verification: "OWNER_REPORTED",
    provider: p.vendorName,
    actualCost: actualCostInr(p),
    documents: p.completion.map((c) => c.fileId),
    evidenceCount: p.completion.length,
    warranty: p.warranty ? `${p.warranty.months} months, until ${p.warranty.endsOn}: ${p.warranty.terms}` : null,
  };
}

/** Projects that count towards "Historically verified": completion confirmed by the customer, or by staff after a dispute. */
export const confirmedCompletions = (projects: Project[], vendorId: string) => projects.filter((p) => p.vendorId === vendorId && p.status === "COMPLETION_CONFIRMED").length;

export const QUOTE_DISCLOSURE =
  "Vendors set their own prices. Property Intelligence does not do the work, take payments or guarantee the vendor's work, and receives no fee from vendors in this version. Any future referral fee will be shown here before you accept.";

/** Plain labels for statuses, shared by every app that shows vendor work. */
export const QUOTE_REQUEST_STATUS_LABELS: Record<QuoteRequestStatus, string> = {
  OPEN: "Open for quotes",
  ACCEPTED: "Quote chosen",
  CLOSED: "Closed",
  EXPIRED: "Expired",
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  AGREED: "Agreed, not started",
  IN_PROGRESS: "In progress",
  COMPLETED: "Vendor says complete",
  COMPLETION_CONFIRMED: "Completion confirmed",
  DISPUTED: "Disputed",
  CANCELLED: "Cancelled",
};

/** Whole rupees in the Indian grouping (₹1,24,000): exact amounts for quotes, invoices and contracts. */
export const formatRupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** A quote as the customer sees it: compared with the platform estimate, with the vendor's five states. */
export type CustomerQuote = Quote & { againstEstimate: ReturnType<typeof againstEstimate>; vendorStates: VendorStates | null; vendorCategories: ServiceCategory[] };

/** A quote request as the customer sees it: which vendors were invited stays private; only how many. */
export type CustomerQuoteRequest = Omit<QuoteRequest, "invitedVendorIds"> & { invitedCount: number; disclosure: string; quotes: CustomerQuote[] };

/* ---------------- Unused accounts (accounts.ts) ---------------- */

/** What keeps an unused vendor account as it is. A running warranty only stops its deletion: the customer may need the vendor. */
export function vendorAccountHolds(projects: Project[], quotes: Quote[], today: string, deleting: boolean): string[] {
  const open = projects.filter((p) => p.status !== "COMPLETION_CONFIRMED" && p.status !== "CANCELLED").map((p) => `Project ${p.id} is still open.`);
  const waiting = quotes.filter((q) => q.status === "SUBMITTED" && q.validUntil >= today).map((q) => `Quote ${q.id} waits for the customer until ${q.validUntil}.`);
  const warranties = deleting ? projects.filter((p) => p.status === "COMPLETION_CONFIRMED" && p.warranty && p.warranty.endsOn >= today).map((p) => `The warranty for ${p.id} runs until ${p.warranty!.endsOn}.`) : [];
  return [...open, ...waiting, ...warranties];
}

/** The record without anything about a person. Projects keep the business name: it is the customer's record of who did the work. */
export function erasedVendor(v: Vendor, at: string): Vendor {
  return {
    id: v.id, userId: `deleted:${v.id}`, email: null, businessName: "Deleted vendor", contactName: "Deleted vendor", phone: "", gstin: null, categories: v.categories, cities: v.cities, yearsInBusiness: null, about: "",
    createdAt: v.createdAt, updatedAt: at, documents: [], businessVerified: null, licences: [], platformApproved: null, suspended: null, dormantSince: null, deletedAt: at,
  };
}

/** What deleting a vendor's account does, as staff and the vendor see it first. `credentials`: files uploaded for checks. */
export function vendorDeletionPlan(vendor: Vendor | null, projects: Project[], quotes: Quote[], credentials: number, today: string): DeletionPlan {
  const own = vendor && !vendor.deletedAt;
  return {
    holds: own ? vendorAccountHolds(projects, quotes, today, true) : [],
    erase: own ? ["Business profile: contact person, phone, e-mail, GSTIN, description, licences and our checks of them.", `${credentials} file${credentials === 1 ? "" : "s"} uploaded for our checks.`] : [],
    anonymise: [],
    retain: own ? [{ what: `${projects.length} project${projects.length === 1 ? "" : "s"} and ${quotes.length} quote${quotes.length === 1 ? "" : "s"}, with the business name, invoices and warranty`, why: "They are the customers' records of work on their homes." }] : [],
    counts: { jobsAnonymised: 0, casesAnonymised: 0, documentsErased: own ? credentials : 0, propertiesUnlinked: 0, consentsUnlinked: 0 },
  };
}
