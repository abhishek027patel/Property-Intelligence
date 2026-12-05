// Ported from frontend/figma/lib/domain/operations.ts — keep in sync until both move to packages/domain.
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
