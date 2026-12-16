import type { Lead, Project, Quote, QuoteRequestStatus, Vendor, VendorStates } from "@pi/domain/vendors";

/** What the API returns (packages/domain/src/vendors.ts; backend/monolith/src/modules/vendors). */
export type VendorView = Vendor & { states: VendorStates };
export type LeadRow = Lead & { status: QuoteRequestStatus; myQuote: Quote | null };
export type LeadDetail = Lead & { status: QuoteRequestStatus; myQuotes: Quote[] };
export type ProjectView = Omit<Project, "customerId">;
