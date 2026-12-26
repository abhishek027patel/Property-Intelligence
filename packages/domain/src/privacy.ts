/**
 * Privacy (SSOT 57, 59; DPDP Act 2023): consent per purpose with the policy version accepted, the customer's own
 * data export, and account deletion. Legal wording, retention periods and what must be kept are decisions for the
 * product owner and counsel; until then policies are marked as drafts.
 */
import type { StoredDocument } from "./documents.ts";
import type { OpsJob } from "./operations.ts";
import type { SupportCase } from "./support.ts";

/* ---------------- Policies and consent ---------------- */

export type PolicyVersions = {
  termsVersion: string;
  privacyNoticeVersion: string;
  /** False until counsel has approved the wording. The product shows the policies as drafts until then. */
  reviewedByCounsel: boolean;
};

export const DRAFT_POLICIES: PolicyVersions = { termsVersion: "draft-2026-12", privacyNoticeVersion: "draft-2026-12", reviewedByCounsel: false };

export type ConsentPurpose = "service" | "ai-training";

export const CONSENT_PURPOSES: Record<ConsentPurpose, { label: string; description: string; required: boolean }> = {
  service: {
    label: "Terms and privacy notice",
    description: "Needed to use the service: we use your details and your property's information to run your inspection and deliver your report.",
    required: true,
  },
  "ai-training": {
    label: "Help improve our AI (optional)",
    description: "Allow anonymised photos, findings and documents to be used to test and improve the platform's AI. No names, contact details or addresses. You can withdraw at any time.",
    required: false,
  },
};

export type ConsentSource = "intake" | "account";

/** Append-only: a change of mind is a new record, never an edit. */
export type ConsentRecord = {
  id: string;
  customerId: string;
  purpose: ConsentPurpose;
  granted: boolean;
  termsVersion: string;
  privacyNoticeVersion: string;
  at: string;
  source: ConsentSource;
};

export function newConsent(input: { id: string; customerId: string; purpose: ConsentPurpose; granted: boolean; policies: PolicyVersions; at: string; source: ConsentSource }): ConsentRecord {
  return {
    id: input.id,
    customerId: input.customerId,
    purpose: input.purpose,
    granted: input.granted,
    termsVersion: input.policies.termsVersion,
    privacyNoticeVersion: input.policies.privacyNoticeVersion,
    at: input.at,
    source: input.source,
  };
}

/** The latest decision per purpose for one customer. */
export function currentConsents(records: readonly ConsentRecord[], customerId: string): Record<ConsentPurpose, ConsentRecord | null> {
  const result: Record<ConsentPurpose, ConsentRecord | null> = { service: null, "ai-training": null };
  for (const r of records) {
    if (r.customerId !== customerId) continue;
    const prev = result[r.purpose];
    if (!prev || r.at >= prev.at) result[r.purpose] = r;
  }
  return result;
}

/** True when the customer has not accepted the current terms and privacy notice. */
export function needsAcceptance(records: readonly ConsentRecord[], customerId: string, policies: PolicyVersions): boolean {
  const s = currentConsents(records, customerId).service;
  return !s || !s.granted || s.termsVersion !== policies.termsVersion || s.privacyNoticeVersion !== policies.privacyNoticeVersion;
}

export function consentChangeProblem(purpose: ConsentPurpose, granted: boolean): string | null {
  if (CONSENT_PURPOSES[purpose].required && !granted) {
    return "The terms and privacy notice are needed to use the service. To stop using it, request deletion of your account instead.";
  }
  return null;
}

export function policyProblems(p: PolicyVersions): string[] {
  const problems: string[] = [];
  const ok = (v: string) => /^[A-Za-z0-9._-]{1,40}$/.test(v);
  if (!ok(p.termsVersion)) problems.push("Terms version: 1–40 letters, digits, dots, dashes or underscores.");
  if (!ok(p.privacyNoticeVersion)) problems.push("Privacy notice version: 1–40 letters, digits, dots, dashes or underscores.");
  return problems;
}

/* ---------------- Account deletion ---------------- */

export type DeletionStatus = "RECEIVED" | "COMPLETED" | "CANCELLED";

export type DeletionOutcome = {
  jobsAnonymised: number;
  casesAnonymised: number;
  documentsErased: number;
  propertiesUnlinked: number;
  consentsUnlinked: number;
  /** Present only when the customer had added Passport entries. */
  passportEntriesErased?: number;
  /** Present only when the customer had asked vendors for quotes (SSOT 37). */
  vendorRecordsAnonymised?: number;
  /** Mobile devices the customer signed in on (SSOT 141.5). */
  devicesErased?: number;
  /** Purchase figures entered for the decision engine. */
  decisionInputsErased?: number;
  /** Passport links withdrawn and cleared. */
  passportLinksErased?: number;
  /** Design Studio designs erased with every saved version. */
  designsErased?: number;
};

export type DeletionRequest = {
  id: string;
  /** Identity-provider subject; kept so staff can remove the sign-in account and show the request was handled. */
  customerId: string;
  customerName: string;
  reason: string;
  status: DeletionStatus;
  requestedAt: string;
  closedAt: string | null;
  closedBy: string | null;
  outcome: DeletionOutcome | null;
  /** Made by the platform because nobody used the account (accounts.ts), not asked for. */
  source?: "INACTIVITY";
  /** Missing: a customer. For a vendor `customerId` is the sign-in id with the prefix `vendor:` (accounts.ts). */
  audience?: "vendor";
  /** When the sign-in was removed, and by whom. Missing on a completed request: still to do. */
  signInRemovedAt?: string;
  signInRemovedBy?: string;
};

/** The person's id in the sign-in service. */
export const signInId = (r: DeletionRequest) => (r.audience === "vendor" ? r.customerId.slice("vendor:".length) : r.customerId);
export const signInRealm = (r: DeletionRequest) => (r.audience === "vendor" ? "pi-partners" : "pi-customers");

export type DeletionInput = {
  customerId: string;
  jobs: readonly OpsJob[];
  cases: readonly SupportCase[];
  documents: readonly StoredDocument[];
  /** Properties the customer created. */
  propertyIds: readonly string[];
  consents: readonly ConsentRecord[];
  /** Active owner entries in the Passports of the customer's properties (optional; only the monolith keeps them). */
  passportEntries?: number;
};

export type DeletionPlan = {
  /** Reasons the deletion must wait. Empty = it can be carried out now. */
  holds: string[];
  erase: string[];
  anonymise: string[];
  retain: { what: string; why: string }[];
  counts: DeletionOutcome;
};

const OPEN_JOB = (j: OpsJob) => (j.status !== "DELIVERED" && j.status !== "CANCELLED") || j.payment === "REFUND_PENDING" || Boolean(j.paymentReview);
const OPEN_CASE = (c: SupportCase) => c.status !== "RESOLVED" && c.status !== "CLOSED";

/** What deleting a customer's account does. Pure: the backend carries it out with `anonymiseJob` etc. */
export function deletionPlan(input: DeletionInput): DeletionPlan {
  const jobs = input.jobs.filter((j) => j.customerId === input.customerId);
  const cases = input.cases.filter((c) => c.customerId === input.customerId);
  const props = new Set(input.propertyIds);
  const documents = input.documents.filter((d) => props.has(d.propertyId) && d.objectKey !== "");
  const consents = input.consents.filter((c) => c.customerId === input.customerId);

  const holds = [
    ...jobs.filter(OPEN_JOB).map((j) => `Job ${j.id} is still open (${j.status.toLowerCase().replace(/_/g, " ")}${j.payment === "REFUND_PENDING" ? ", refund pending" : ""}). Finish or cancel it first.`),
    ...cases.filter(OPEN_CASE).map((c) => `${c.kind === "DISPUTE" ? "Dispute" : "Case"} ${c.id} is still open. Resolve it first.`),
  ];

  return {
    holds,
    erase: [
      `${documents.length} uploaded document${documents.length === 1 ? "" : "s"} (files and file names)`,
      "Contact details on bookings: email, phone, access contact, notes, WhatsApp opt-in, payment links",
      ...(input.passportEntries ? [`${input.passportEntries} Passport entr${input.passportEntries === 1 ? "y" : "ies"} you added (what was done, provider, amount, warranty)`] : []),
    ],
    anonymise: [
      `${jobs.length} booking${jobs.length === 1 ? "" : "s"}: name replaced with "Deleted customer", no link to the account`,
      `${cases.length} support case${cases.length === 1 ? "" : "s"}: customer name removed; messages kept as the record of the case`,
      `${props.size} propert${props.size === 1 ? "y" : "ies"}: no longer linked to the account`,
      `${consents.length} consent record${consents.length === 1 ? "" : "s"}: kept as proof of consent, no longer linked to the account`,
    ],
    retain: [
      { what: "Payment and refund records (amount, date, method, reference)", why: "Accounting and tax records. Retention period to be confirmed by counsel." },
      { what: "Property, inspection, evidence and report", why: "They describe the building, not the customer (the property is the central record). Kept without any link to the customer. To be confirmed by the product owner and counsel." },
      { what: "Audit log entries", why: "Append-only record of who did what; needed for security and disputes. Retention period to be confirmed by counsel." },
    ],
    counts: {
      jobsAnonymised: jobs.length,
      casesAnonymised: cases.length,
      documentsErased: documents.length,
      propertiesUnlinked: props.size,
      consentsUnlinked: consents.length,
      ...(input.passportEntries ? { passportEntriesErased: input.passportEntries } : {}),
    },
  };
}

/** Replaces the link to the account after deletion; unique per request so records stay distinguishable. */
export function pseudonym(requestId: string): string {
  return `deleted:${requestId}`;
}

export const DELETED_NAME = "Deleted customer";

export function anonymiseJob(job: OpsJob, requestId: string): OpsJob {
  return {
    ...job,
    customerName: DELETED_NAME,
    customerId: pseudonym(requestId),
    customerEmail: null,
    customerPhone: null,
    accessContact: undefined,
    customerNotes: "",
    whatsappOptIn: false,
    paymentLink: null,
  };
}

export function anonymiseCase(c: SupportCase, requestId: string): SupportCase {
  return {
    ...c,
    customerId: pseudonym(requestId),
    customerName: DELETED_NAME,
    messages: c.messages.map((m) => (m.from === "customer" ? { ...m, author: DELETED_NAME } : m)),
  };
}

export function eraseDocument(d: StoredDocument): StoredDocument {
  // The AI's reading holds names, addresses and amounts from the paper itself: it goes with the file.
  const { aiReview: _aiReview, ...rest } = d;
  return { ...rest, fileName: "Erased at the customer's request", objectKey: "", stored: false, sha256: "", sizeBytes: 0, uploadedBy: "deleted", notes: [] };
}

export function deletionRequestProblem(existing: readonly DeletionRequest[], customerId: string): string | null {
  return existing.some((r) => r.customerId === customerId && r.status === "RECEIVED") ? "A deletion request is already being processed." : null;
}
