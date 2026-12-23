import { vendorStates } from "@pi/domain/vendors";
import type { LeadDetail, LeadRow, ProjectView, VendorView } from "@/lib/types";

/**
 * Sample data for reviewing the portal without a backend (AGENTS.md: typed sample data behind lib/). Every screen
 * that shows it says so. Synthetic names only; nothing here is a real vendor, customer or property.
 */
const vendor = {
  id: "V-SAMPLE",
  userId: "sample",
  email: null,
  businessName: "Sample Waterproofing Works",
  contactName: "Sample Owner",
  phone: "+919800000000",
  gstin: null,
  categories: ["Waterproofing", "Painting"],
  cities: ["Indore"],
  yearsInBusiness: 8,
  about: "Sample profile for reviewing the portal.",
  createdAt: "2026-12-01T09:00:00Z",
  updatedAt: "2026-12-01T09:00:00Z",
  documents: [{ fileId: "PF-SAMPLE", kind: "GST certificate", fileName: "gst-certificate.pdf", uploadedAt: "2026-12-01T09:00:00Z" }],
  businessVerified: { at: "2026-12-02T10:00:00Z", by: "Sample vendor manager", note: "Sample check" },
  licences: [],
  platformApproved: { at: "2026-12-02T10:05:00Z", by: "Sample vendor manager", note: "Sample approval" },
  suspended: null,
} satisfies Omit<VendorView, "states">;

export const SAMPLE_VENDOR: VendorView = { ...vendor, states: vendorStates(vendor, 1, "2026-12-16") };

const lead = {
  id: "QR-SAMPLE1",
  propertyId: "PI-IND-2026-000184",
  startedBy: "customer" as const,
  findingId: "F-014",
  design: null,
  category: "Waterproofing" as const,
  city: "Indore",
  propertyType: "Apartment",
  title: "Damp patch on the north bedroom wall",
  scope: "Find the source of moisture behind the north bedroom wall (surface dampness and blistering paint) and repair it, then repaint the treated area.",
  sharedEvidence: [{ id: "E-SAMPLE", label: "North bedroom wall" }],
  createdAt: "2026-12-15T08:30:00Z",
  expiresAt: "2026-12-29T08:30:00Z",
  acceptedQuoteId: null,
  closedReason: null,
};

export const SAMPLE_LEADS: LeadRow[] = [
  { ...lead, status: "OPEN", myQuote: null },
  {
    ...lead,
    id: "QR-SAMPLE2",
    title: "Terrace waterproofing",
    scope: "Re-do the terrace waterproofing above the living room before the monsoon.",
    sharedEvidence: [],
    createdAt: "2026-12-10T08:30:00Z",
    status: "ACCEPTED",
    myQuote: null,
  },
];

export const SAMPLE_LEAD: LeadDetail = { ...lead, status: "OPEN", myQuotes: [] };

export const SAMPLE_PROJECTS: ProjectView[] = [
  {
    id: "PRJ-SAMPLE",
    requestId: "QR-SAMPLE2",
    quoteId: "Q-SAMPLE",
    vendorId: "V-SAMPLE",
    vendorName: "Sample Waterproofing Works",
    propertyId: "PI-IND-2026-000184",
    title: "Terrace waterproofing",
    category: "Waterproofing",
    contractInr: 48000,
    warrantyMonths: 24,
    warrantyTerms: "Leakage through the treated terrace",
    status: "IN_PROGRESS",
    milestones: [
      { id: "M1", title: "Surface preparation", amountInr: 12000, dueOn: "2026-12-18", status: "CONFIRMED" },
      { id: "M2", title: "Membrane and protection screed", amountInr: 36000, dueOn: "2026-12-24", status: "PLANNED" },
    ],
    invoices: [{ id: "I1", number: "SWW-1042", milestoneId: "M1", amountInr: 12000, gstInr: 2160, issuedOn: "2026-12-18", fileId: null, status: "PAID", paidOn: "2026-12-19" }],
    completion: [],
    completionNote: "",
    customerContact: { name: "Sample Customer", phone: null, email: null, sharedAt: "2026-12-12T10:00:00Z" },
    warranty: null,
    disputeReason: null,
    passportEntryId: null,
    createdAt: "2026-12-12T10:00:00Z",
    history: [
      { at: "2026-12-12T10:00:00Z", by: "customer", action: "Quote version 1 accepted; contact shared with the vendor" },
      { at: "2026-12-13T09:00:00Z", by: "vendor", action: "Milestones set" },
      { at: "2026-12-16T09:00:00Z", by: "vendor", action: "Work started" },
    ],
  },
];
