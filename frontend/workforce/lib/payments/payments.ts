"use client";

import type { OpsJob } from "@pi/domain/operations";
import { api, ApiError } from "@/lib/api/client";
import { putJob } from "@/lib/operations/ops-store";

export type PaymentMethod = "UPI" | "BANK_TRANSFER" | "CARD" | "CASH" | "GATEWAY";
export const paymentMethods: { value: PaymentMethod; label: string }[] = [
  { value: "UPI", label: "UPI" },
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "CARD", label: "Card" },
  { value: "CASH", label: "Cash" },
];

/** Records a manual payment or refund with its reference (API mode). The job's payment status moves with it. */
export async function recordPayment(input: { jobId: string; kind: "PAYMENT" | "REFUND"; amountInr: number; method: PaymentMethod; reference: string; note: string }): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const { data } = await api<{ job: OpsJob }>("/v1/admin/payments", { method: "POST", body: input });
    putJob(data.job);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Could not record it. Try again." };
  }
}
