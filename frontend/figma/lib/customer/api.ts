"use client";

import type { PropertySummary, PropertyWorkspace } from "@pi/domain/property";
import type { JobStatus, OpsJob, PaymentStatus } from "@pi/domain/operations";
import { ApiError, createApiClient } from "@pi/web-auth/api";
import { API_URL } from "@/lib/config";
import { customerAuth } from "./auth";

export { ApiError };

const api = createApiClient({
  baseUrl: API_URL,
  authHeaders: async (): Promise<Record<string, string>> => {
    const token = await customerAuth.accessToken();
    if (!token) throw new ApiError(401, "Please sign in again.", []);
    return { authorization: `Bearer ${token}` };
  },
});

export type CustomerJob = { id: string; product: OpsJob["product"]; priceInr: number; status: JobStatus; payment: PaymentStatus; requestedAt: string; scheduledAt: string | null; payOnline: boolean };
export type MyProperty = PropertySummary & { createdAt: string; reportAvailable: boolean; jobs: CustomerJob[] };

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

export const customerApi = {
  myProperties: async () => (await api<MyProperty[]>("/v1/me/properties")).data,
  createProperty: async (input: IntakeInput) => (await api<PropertySummary>("/v1/properties", { method: "POST", body: input })).data,
  bookInspection: async (propertyId: string, body: { product: OpsJob["product"]; notes: string; accessContact: string; preferredDates: string[]; phone?: string; whatsappOptIn: boolean }) =>
    (await api<CustomerJob>(`/v1/properties/${encodeURIComponent(propertyId)}/inspection-requests`, { method: "POST", body })).data,
  workspace: async (propertyId: string) => (await api<PropertyWorkspace>(`/v1/properties/${encodeURIComponent(propertyId)}/workspace`)).data,
  /** Online payment page for the customer's unpaid job (Razorpay). */
  paymentLink: async (jobId: string) => (await api<{ url: string }>(`/v1/me/jobs/${encodeURIComponent(jobId)}/payment-link`, { method: "POST" })).data.url,
  /** A protected file (evidence photo) by its API path. */
  file: async (path: string) => {
    if (!/^\/v1\/evidence\/[\w-]+\/content$/.test(path)) throw new ApiError(400, "Invalid file path", []);
    return (await api<Blob>(path, { as: "blob" })).data;
  },
};

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return [e.message, ...e.problems.slice(0, 3)].join(" ");
  return "Something went wrong. Please try again.";
}
