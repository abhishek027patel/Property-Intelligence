/** Operations domain (SSOT 35, A.9, Phase 19). */
import type { PaymentReview } from "./payments.ts";

export type JobStatus =
  | "REQUESTED"
  | "SCHEDULED"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "QA_REVIEW"
  | "APPROVED"
  | "DELIVERED"
  | "CANCELLED";

export type PaymentStatus = "PENDING" | "PAID" | "REFUND_PENDING" | "REFUNDED";

export type QaDecision = "PENDING" | "APPROVED" | "CHANGES_REQUESTED";

export type QaFindingReview = {
  findingId: string;
  title: string;
  severity: string;
  evidenceCount: number;
  decision: QaDecision;
  note: string;
};

export type AuditEntry = { at: string; actor: string; action: string };

export type Inspector = { id: string; name: string; city: string };

export type OpsJob = {
  id: string;
  propertyId: string;
  propertyTitle: string;
  city: string;
  customerName: string;
  /** Identity-provider subject of the customer who booked it (absent on sample jobs). */
  customerId?: string;
  /** How the inspector reaches the property (shared with the assigned inspector only). */
  accessContact?: string;
  /** For notifications about this job ("inspection scheduled", "report ready"). */
  customerEmail?: string | null;
  /** Indian mobile number in E.164 (+91…), given at booking. */
  customerPhone?: string | null;
  /** Explicit opt-in to WhatsApp updates (DPDP: consent per purpose). */
  whatsappOptIn?: boolean;
  /** Online payment link, when a payment gateway is configured. */
  paymentLink?: { id: string; url: string; expiresAt: string | null } | null;
  /** The product's name when booked (products are edited by admins; the booking keeps its name and price). */
  product: string;
  /** What the customer pays (after any discount). */
  priceInr: number;
  /** Price before discount and the offer used, when booked with dynamic pricing (absent on older jobs). */
  listPriceInr?: number;
  discountInr?: number;
  offer?: { id: string; label: string; code: string | null } | null;
  payment: PaymentStatus;
  /** Money that does not fit the booking (paid twice, or too little): staff must return it or settle it. */
  paymentReview?: PaymentReview | null;
  status: JobStatus;
  requestedAt: string;
  scheduledAt: string | null;
  inspectorId: string | null;
  customerNotes: string;
  internalNotes: string;
  qa: QaFindingReview[];
  /** Set while the inspection is back with the inspector after QA; cleared when it is submitted again. */
  returned?: { at: string; reason: string } | null;
  audit: AuditEntry[];
};

/** Staff screens list every open job, and finished ones requested in the last so many days. */
export const RECENT_DAYS = 90;

export const statusLabel: Record<JobStatus, string> = {
  REQUESTED: "Requested",
  SCHEDULED: "Scheduled",
  IN_PROGRESS: "In progress",
  SUBMITTED: "Submitted",
  QA_REVIEW: "QA review",
  APPROVED: "Approved",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export const paymentLabel: Record<PaymentStatus, string> = {
  PENDING: "Payment pending",
  PAID: "Paid",
  REFUND_PENDING: "Refund pending",
  REFUNDED: "Refunded",
};

/**
 * The default products and launch prices in INR (including taxes), until an admin changes them in Settings.
 * Set against the market in December 2026: a full inspection of a 2–3 BHK flat usually costs ₹10,000–12,000 and a
 * lawyer's document check ₹1,500–5,000, so a new company starts just below. Price points stay a Phase 0 test (SSOT 138).
 */
export const PRODUCTS: Record<string, { priceInr: number; description: string; siteVisit: boolean; available: boolean }> = {
  "Inspection + Report": { priceInr: 8_999, description: "On-site inspection by a qualified inspector, evidence, and a QA-reviewed Property Health Report.", siteVisit: true, available: true },
  /** Off (owner, 27 Dec 2026): there is no way yet to do a review without a visit, and its report would say "inspected on site". */
  "Digital Review": { priceInr: 2_499, description: "Review of the documents and photos you provide. No site visit.", siteVisit: false, available: false },
};
