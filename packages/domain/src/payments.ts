/**
 * What a payment record means for a booking (SSOT 140.4 Payments). Records say what money moved; the job's payment
 * status follows from them. No part payments: a booking is paid when its full price is recorded.
 */
import type { OpsJob } from "./operations.ts";

/** Exact rupees: staff send and return this amount, so it is never rounded. */
export const exactInr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export type MoneyMoved = { kind: "PAYMENT" | "REFUND"; amountInr: number };
/** Money that needs a decision: paid twice, or less than the price. `amountInr` is what the customer should get back. */
export type PaymentReview = { at: string; reason: string; amountInr: number };

export type Balance = { receivedInr: number; refundedInr: number; netInr: number };

export function balance(records: readonly MoneyMoved[]): Balance {
  const sum = (kind: MoneyMoved["kind"]) => records.reduce((n, r) => (r.kind === kind ? n + r.amountInr : n), 0);
  const receivedInr = sum("PAYMENT"), refundedInr = sum("REFUND");
  return { receivedInr, refundedInr, netInr: receivedInr - refundedInr };
}

type Paying = Pick<OpsJob, "priceInr" | "payment" | "paymentReview">;

/** Still to pay for an unpaid booking; what must go back otherwise. 0: nothing of that kind to record. */
export function amountDue(kind: MoneyMoved["kind"], job: Paying, b: Balance): number {
  if (kind === "PAYMENT") return job.payment === "PENDING" ? Math.max(0, job.priceInr - b.netInr) : 0;
  // A booking marked paid before records were kept has none: its price is what was paid.
  if (job.payment === "REFUND_PENDING") return b.netInr > 0 ? b.netInr : job.priceInr;
  return job.paymentReview?.amountInr ?? 0;
}

/** Why staff cannot record this amount, or null. A smaller refund needs its reason in the note. */
export function amountProblem(kind: MoneyMoved["kind"], amountInr: number, note: string, job: Paying, b: Balance): string | null {
  const due = amountDue(kind, job, b);
  if (due === 0) return null; // the workflow says why nothing can be recorded
  if (kind === "PAYMENT") return amountInr === due ? null : `Record the full amount, ${exactInr(due)}. Part payments are not taken.`;
  if (amountInr > due) return `At most ${exactInr(due)} can go back to the customer.`;
  return amountInr < due && note.trim() === "" ? `The customer is due ${exactInr(due)}. Say in the note why less goes back.` : null;
}

/** Whether the records agree with the booking's payment status. */
export function matchesRecords(job: Paying, b: Balance): boolean {
  if (job.paymentReview) return false;
  switch (job.payment) {
    case "PENDING":
      return b.netInr === 0;
    case "PAID":
      return b.netInr === job.priceInr;
    case "REFUND_PENDING":
      return b.netInr > 0;
    case "REFUNDED":
      return b.refundedInr > 0 && b.netInr >= 0;
  }
}
