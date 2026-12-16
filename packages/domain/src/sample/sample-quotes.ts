import { QUOTE_DISCLOSURE, type CustomerQuoteRequest, type VendorStates } from "../vendors.ts";
import { SAMPLE_PROPERTY_ID } from "./sample-property.ts";

/**
 * SAMPLE DATA — an illustrative quote request on the sample property's finding F-014, shown so the flow can be
 * seen without an account. Not real vendors, prices or checks; every screen that shows it labels it as sample.
 */
const states = (verified: boolean, approved: boolean, completions: number): VendorStates => ({
  registered: { yes: true, since: "2026-09-01T10:00:00Z" },
  verified: { yes: verified, check: verified ? { at: "2026-09-03T10:00:00Z", by: "Sample reviewer", note: "Sample check" } : null },
  licensed: { categories: [], expired: [] },
  platformApproved: { yes: approved, check: approved ? { at: "2026-09-04T10:00:00Z", by: "Sample reviewer", note: "Sample approval" } : null, suspended: false },
  historicallyVerified: { yes: completions >= 3, confirmedCompletions: completions, needed: 3 },
});

const base = { requestId: "QR-SAMPLE1", status: "SUBMITTED" as const, gstIncluded: true, decidedAt: null, version: 1 };

export const sampleQuoteRequest: CustomerQuoteRequest = {
  id: "QR-SAMPLE1",
  propertyId: SAMPLE_PROPERTY_ID,
  customerId: "sample",
  startedBy: "customer",
  findingId: "F-014",
  category: "Waterproofing",
  city: "Indore, Madhya Pradesh",
  propertyType: "Apartment",
  title: "Possible moisture intrusion",
  scope: "Find and fix the source of moisture on the primary bedroom's north wall; repaint the affected area.",
  sharedEvidence: [{ id: "EV-042", label: "Inspector photograph" }, { id: "EV-043", label: "Inspector photograph" }],
  estimate: { min: 18_000, max: 34_000 },
  estimateBasis: "Sample platform estimate",
  consentAt: "2026-12-10T09:00:00Z",
  status: "OPEN",
  createdAt: "2026-12-10T09:00:00Z",
  expiresAt: "2026-12-24T09:00:00Z",
  acceptedQuoteId: null,
  closedReason: null,
  invitedCount: 3,
  disclosure: QUOTE_DISCLOSURE,
  quotes: [
    {
      ...base,
      id: "QT-SAMPLE1",
      vendorId: "V-SAMPLE1",
      vendorName: "Sample Waterproofing Works",
      lines: [{ description: "Facade sealant and crack repair", amountInr: 14_000 }, { description: "Internal wall treatment and repaint", amountInr: 12_500 }],
      totalInr: 26_500,
      validUntil: "2027-01-09",
      startWithinDays: 5,
      durationDays: 4,
      warrantyMonths: 12,
      warrantyTerms: "Sample terms: re-treatment if dampness returns at the same spot.",
      notes: "Sample quote.",
      submittedAt: "2026-12-11T12:00:00Z",
      againstEstimate: "within",
      vendorStates: states(true, true, 4),
      vendorCategories: ["Waterproofing", "Painting"],
    },
    {
      ...base,
      id: "QT-SAMPLE2",
      vendorId: "V-SAMPLE2",
      vendorName: "Sample Home Repairs",
      lines: [{ description: "Source investigation, sealant, repaint", amountInr: 39_000 }],
      totalInr: 39_000,
      validUntil: "2026-12-31",
      startWithinDays: 10,
      durationDays: 6,
      warrantyMonths: 0,
      warrantyTerms: "",
      notes: "Sample quote.",
      submittedAt: "2026-12-12T15:00:00Z",
      againstEstimate: "above",
      vendorStates: states(true, true, 1),
      vendorCategories: ["Waterproofing"],
    },
  ],
};
