import type { DesignQuoteInput } from "@pi/domain/design-quotes";
import type { CustomerQuoteRequest, Project, ProjectAction } from "@pi/domain/vendors";
import { api } from "./designs";

/** Quotes from makers (SSOT 137.10). Needs the API: nothing is sent to anyone in sample mode. */
export type DesignQuotes = { requests: CustomerQuoteRequest[]; projects: Project[] };
const at = (designId: string) => `/v1/designs/${encodeURIComponent(designId)}/quote-requests`;

export const quotes = {
  list: async (designId: string) => (await api<DesignQuotes>(at(designId))).data,
  ask: async (designId: string, input: DesignQuoteInput) => (await api<CustomerQuoteRequest>(at(designId), { method: "POST", body: input })).data,
  accept: async (requestId: string, quoteId: string, phone: string | null) => (await api<Project>(`/v1/quote-requests/${encodeURIComponent(requestId)}/accept`, { method: "POST", body: { quoteId, phone } })).data,
  close: async (requestId: string) => (await api<CustomerQuoteRequest>(`/v1/quote-requests/${encodeURIComponent(requestId)}/close`, { method: "POST", body: { reason: "" } })).data,
  act: async (projectId: string, action: ProjectAction) => (await api<Project>(`/v1/projects/${encodeURIComponent(projectId)}/actions`, { method: "POST", body: action })).data,
};
