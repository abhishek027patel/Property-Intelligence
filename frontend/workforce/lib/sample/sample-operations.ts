import type { Inspector, OpsJob } from "@pi/domain/operations";
import type { InspectorProfile } from "@pi/domain/inspectors";

/** SAMPLE operations data: fictional customers, inspectors and jobs. */

export const sampleInspectors: Inspector[] = [
  { id: "INS-01", name: "Sample Inspector A", city: "Indore" },
  { id: "INS-02", name: "Sample Inspector B", city: "Indore" },
  { id: "INS-03", name: "Sample Inspector C", city: "Pune" },
];

const qaFromReport = [
  { findingId: "F-014", title: "Possible moisture intrusion", severity: "MEDIUM", evidenceCount: 6 },
  { findingId: "F-009", title: "Distribution board labelling incomplete", severity: "MEDIUM", evidenceCount: 3 },
  { findingId: "F-021", title: "Balcony sealant deterioration", severity: "LOW", evidenceCount: 4 },
].map((f) => ({ ...f, decision: "PENDING" as const, note: "" }));

export function sampleOpsJobs(): OpsJob[] {
  return [
    {
      id: "JOB-2045",
      propertyId: "PI-IND-2026-000212",
      propertyTitle: "2 BHK Apartment",
      city: "Indore",
      customerName: "Sample Buyer 1",
      product: "Inspection + Report",
      priceInr: 14_900,
      payment: "PENDING",
      status: "REQUESTED",
      requestedAt: "2026-01-20T11:20:00+05:30",
      scheduledAt: null,
      inspectorId: null,
      customerNotes: "Token payment due in 5 days. Needs report before then.",
      internalNotes: "",
      qa: [],
      audit: [{ at: "2026-01-20T11:20:00+05:30", actor: "Customer", action: "Inspection requested" }],
    },
    {
      id: "JOB-2044",
      propertyId: "PI-IND-2026-000209",
      propertyTitle: "Independent home",
      city: "Indore",
      customerName: "Sample Buyer 2",
      product: "Inspection + Report",
      priceInr: 14_900,
      payment: "PAID",
      status: "REQUESTED",
      requestedAt: "2026-01-19T16:05:00+05:30",
      scheduledAt: null,
      inspectorId: null,
      customerNotes: "Seller available on weekends only.",
      internalNotes: "",
      qa: [],
      audit: [
        { at: "2026-01-19T16:05:00+05:30", actor: "Customer", action: "Inspection requested" },
        { at: "2026-01-19T16:06:00+05:30", actor: "Payment gateway", action: "Payment recorded" },
      ],
    },
    {
      id: "JOB-2042",
      propertyId: "PI-PUN-2026-000207",
      propertyTitle: "2 BHK Apartment",
      city: "Pune",
      customerName: "Sample Buyer 3",
      product: "Inspection + Report",
      priceInr: 14_900,
      payment: "PAID",
      status: "SCHEDULED",
      requestedAt: "2026-01-15T10:00:00+05:30",
      scheduledAt: "2026-01-19T15:30:00+05:30",
      inspectorId: "INS-03",
      customerNotes: "Top-floor flat. Terrace access may need the society's permission.",
      internalNotes: "",
      qa: [],
      audit: [{ at: "2026-01-15T10:00:00+05:30", actor: "Customer", action: "Inspection requested" }],
    },
    {
      id: "JOB-2041",
      propertyId: "PI-IND-2026-000184",
      propertyTitle: "3 BHK Apartment",
      city: "Indore",
      customerName: "Sample Buyer 4",
      product: "Inspection + Report",
      priceInr: 14_900,
      payment: "PAID",
      status: "SUBMITTED",
      requestedAt: "2026-01-12T09:30:00+05:30",
      scheduledAt: "2026-01-18T10:00:00+05:30",
      inspectorId: "INS-01",
      customerNotes: "Buyer is worried about monsoon seepage.",
      internalNotes: "",
      qa: qaFromReport,
      audit: [
        { at: "2026-01-12T09:30:00+05:30", actor: "Customer", action: "Inspection requested" },
        { at: "2026-01-12T09:31:00+05:30", actor: "Payment gateway", action: "Payment recorded" },
        { at: "2026-01-13T12:00:00+05:30", actor: "Operations", action: "Scheduled with INS-01" },
        { at: "2026-01-18T10:02:00+05:30", actor: "INS-01", action: "Inspection started" },
        { at: "2026-01-18T12:40:00+05:30", actor: "INS-01", action: "Inspection submitted" },
      ],
    },
    {
      id: "JOB-2038",
      propertyId: "PI-IND-2026-000171",
      propertyTitle: "Villa",
      city: "Indore",
      customerName: "Sample Buyer 5",
      product: "Digital Review",
      priceInr: 4_900,
      payment: "PAID",
      status: "DELIVERED",
      requestedAt: "2026-01-05T14:00:00+05:30",
      scheduledAt: null,
      inspectorId: null,
      customerNotes: "",
      internalNotes: "Digital review only — no site visit.",
      qa: [],
      audit: [{ at: "2026-01-07T18:00:00+05:30", actor: "Operations", action: "Report delivered to customer" }],
    },
  ];
}

/** The sample jobs are dated January 2026; screens that need "today" use this so they show the data. */
export const SAMPLE_TODAY = "2026-01-20";

/** SAMPLE inspector profiles for screens that need availability and capacity. */
export function sampleInspectorProfiles(): InspectorProfile[] {
  return sampleInspectors.map((i) => ({ id: i.id, name: i.name, cities: [i.city], qualifications: ["Sample data"], active: true, userId: null, unavailable: [], dailyCapacity: 2 }));
}
