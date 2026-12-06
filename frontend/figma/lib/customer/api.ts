"use client";

import type { PropertySummary, PropertyWorkspace } from "@pi/domain/property";
import type { JobStatus, OpsJob, PaymentStatus } from "@pi/domain/operations";
import type { CaseKind, SupportCase } from "@pi/domain/support";
import type { DocumentType } from "@pi/domain/documents";
import type { ProductSetting } from "@pi/domain/settings";
import type { MissingDocument, PropertyDocument } from "@pi/domain/property";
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
