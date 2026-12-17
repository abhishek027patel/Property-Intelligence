import type { ChecklistItem, InspectionJob } from "../inspection.ts";

/**
 * SAMPLE inspection jobs and checklist v0, shared by the web inspector app and the mobile app. The checklist follows SSOT Section 5 and must be replaced by the
 * reviewed Property Condition Taxonomy (SSOT 23) before real inspections.
 */

export const sampleJobs: InspectionJob[] = [
  {
    id: "JOB-2041",
    propertyId: "PI-IND-2026-000184",
    propertyTitle: "3 BHK Apartment",
    address: "Sample Residency, Tower B, Flat 702, Vijay Nagar, Indore",
    scheduledAt: "2026-01-18T10:00:00+05:30",
    accessContact: "Seller's representative · contact shared by operations",
    customerNotes: "Buyer is worried about monsoon seepage. Please check the north-facing bedroom carefully.",
    checklistId: "RES-V0",
  },
  {
    id: "JOB-2042",
    propertyId: "PI-PUN-2026-000207",
    propertyTitle: "2 BHK Apartment",
    address: "Sample Heights, Wing A, Flat 304, Baner, Pune",
    scheduledAt: "2026-01-19T15:30:00+05:30",
    accessContact: "Broker · contact shared by operations",
    customerNotes: "Top-floor flat. Terrace access may need the society's permission.",
    checklistId: "RES-V0",
  },
];

export const residentialChecklist: ChecklistItem[] = [
  { id: "STR-01", category: "Structure", label: "Walls and visible cracks", guidance: "Note crack width, direction and location. Photograph with a scale reference." },
  { id: "STR-02", category: "Structure", label: "Columns, beams and slab (visible)", guidance: "Look for spalling, exposed reinforcement or deflection." },
  { id: "STR-03", category: "Structure", label: "Dampness indicators", guidance: "Check wall bases, ceilings and wet-area walls.", measurement: { label: "Surface moisture", unit: "%" } },
  { id: "STR-04", category: "Structure", label: "Visible unauthorised structural changes", guidance: "Compare walls and openings with the floor plan, if available." },
  { id: "ELE-01", category: "Electrical", label: "Distribution board", guidance: "Labelling, MCB/RCCB presence, signs of overheating." },
  { id: "ELE-02", category: "Electrical", label: "Earthing indicators", guidance: "Socket tester results where safe to use." },
  { id: "ELE-03", category: "Electrical", label: "Visible wiring and fixtures", guidance: "Exposed joints, loose sockets, overloaded points." },
  { id: "PLU-01", category: "Plumbing", label: "Visible leakage", guidance: "Under sinks, around WCs, ceiling below wet areas." },
  { id: "PLU-02", category: "Plumbing", label: "Water pressure", guidance: "Kitchen and highest bathroom outlet.", measurement: { label: "Pressure", unit: "bar" } },
  { id: "PLU-03", category: "Plumbing", label: "Drainage", guidance: "Run water for 60 seconds; note slow drains or odour." },
  { id: "INT-01", category: "Interior", label: "Flooring", guidance: "Hollow tiles, cracks, unevenness." },
  { id: "INT-02", category: "Interior", label: "Doors and windows", guidance: "Operation, locks, frames, water stains below sills." },
  { id: "INT-03", category: "Interior", label: "Ventilation", guidance: "Kitchen and bathroom exhaust, cross-ventilation." },
  { id: "EXT-01", category: "Exterior", label: "Facade and external walls (visible)", guidance: "Cracks, failed sealant, vegetation, stains." },
  { id: "EXT-02", category: "Exterior", label: "Balcony and terrace", guidance: "Slope, drainage outlet, sealant, railing stability." },
  { id: "EXT-03", category: "Exterior", label: "Common areas", guidance: "Stairs, lift lobby, fire exits — observations only." },
];

export function getInspectionJob(jobId: string): InspectionJob | undefined {
  return sampleJobs.find((job) => job.id === jobId);
}
