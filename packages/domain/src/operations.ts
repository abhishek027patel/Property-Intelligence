/** Operations domain (SSOT 35, A.9, Phase 19). */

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
  product: "Inspection + Report" | "Digital Review";
  priceInr: number;
  payment: PaymentStatus;
  status: JobStatus;
  requestedAt: string;
  scheduledAt: string | null;
  inspectorId: string | null;
  customerNotes: string;
  internalNotes: string;
  qa: QaFindingReview[];
  audit: AuditEntry[];
};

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

/** Products and list prices in INR (SSOT 77–83 pricing is a Phase 0 decision; these are placeholders). */
export const PRODUCTS: Record<OpsJob["product"], { priceInr: number; description: string }> = {
  "Inspection + Report": { priceInr: 14_900, description: "On-site inspection by a qualified inspector, evidence, and a QA-reviewed Property Health Report." },
  "Digital Review": { priceInr: 4_900, description: "Review of the documents and photos you provide. No site visit." },
};
