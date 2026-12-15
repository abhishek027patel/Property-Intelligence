/** Illustrative sample property (labelled as sample data in every UI). Shared by both customer frontends. */
import type { EvidenceItem, HealthReport, PropertyWorkspace } from "../property.ts";
import { buildSampleRecords } from "./sample-records.ts";

/**
 * SAMPLE DATA — an illustrative property based on the approved Figma prototype.
 * Not a real property, inspection, reviewer or finding.
 */

function photos(ids: string[], caption: string, start: number): EvidenceItem[] {
  return ids.map((id, index): EvidenceItem => ({
    id,
    kind: id.startsWith("DOC") ? "DOCUMENT" : "PHOTO",
    caption: id.startsWith("DOC") ? "Property document" : index % 2 === 0 ? caption : "Condition detail",
    capturedAt: `2026-01-18T10:${String(start + index).padStart(2, "0")}:00+05:30`,
    capturedBy: "Sample inspector",
    verification: "INSPECTOR_OBSERVED",
  }));
}

export const SAMPLE_PROPERTY_ID = "PI-IND-2026-000184";

const sampleReport: HealthReport = {
  issuedAt: "2026-01-24",
  reviewerLabel: "Sample reviewer · details appear here",
  confidence: {
    band: "MEDIUM",
    basis: "64 evidence items across 6 sources; moisture source and electrical load still need confirmation.",
  },
  evidenceCount: 64,
  documentCount: 17,
  sourceCount: 6,
  decisionSignal: "Proceed with three conditions.",
  decisionDetail:
    "No structural concern was observed in the assessed areas. Confirm the moisture source, validate electrical distribution and obtain the missing completion certificate.",
  decisionPoints: ["No structural concern observed", "Manageable remediation", "Two verification gaps"],
  whatWeKnow:
    "The apartment showed no visible structural distress in the assessed areas. Three manageable issues need resolution or verification. Document review was limited.",
  nextSteps:
    "Confirm the moisture source, validate electrical distribution and obtain the completion certificate before you commit.",
  remediation: { min: 29_000, max: 53_000 },
  remediationNote: "Covers three open findings. Excludes intrusive testing and concealed conditions.",
  aiSynthesis: {
    title: "Moisture evidence may share an exterior cause.",
    text: "Four interior photos and two exterior observations suggest a shared source is plausible. AI-detected — awaiting professional review.",
    findingId: "F-014",
  },
  systems: [
    { system: "Structure", coverage: "ASSESSED", issueCount: 0, note: "No structural concern observed in assessed areas", tone: "good" },
    { system: "Electrical", coverage: "ASSESSED", issueCount: 1, note: "Load distribution needs an electrician's check", tone: "warn" },
    { system: "Plumbing", coverage: "ASSESSED", issueCount: 1, note: "Moisture source not yet confirmed", tone: "blue" },
    { system: "Interior", coverage: "ASSESSED", issueCount: 0, note: "Minor finish wear observed", tone: "good" },
    { system: "Exterior", coverage: "ASSESSED", issueCount: 1, note: "Balcony sealant maintenance due", tone: "good" },
    { system: "Documents", coverage: "LIMITED", issueCount: 2, note: "Completion certificate not provided", tone: "blue" },
  ],
  findings: [
    {
      id: "F-014",
      title: "Possible moisture intrusion",
      system: "Plumbing",
      location: "Primary bedroom · North wall",
      summary: "Elevated surface moisture and local paint blistering may indicate seasonal facade ingress.",
      severity: "MEDIUM",
      confidence: { band: "MEDIUM", basis: "Moisture readings and photos; source not yet confirmed" },
      verification: "INSPECTOR_OBSERVED",
      issue: "ISSUE_IDENTIFIED",
      estimate: { min: 18_000, max: 34_000 },
      professionalReview: "REQUIRED",
      recommendation: "Professional review recommended before commitment",
      evidence: photos(["EV-042", "EV-043", "EV-044", "EV-051", "EV-052", "EV-061"], "Inspector photograph", 42),
      conclusionChain: [
        { label: "Observation", text: "Surface moisture and paint blistering" },
        { label: "Correlation", text: "Exterior sealant wear at the aligned location" },
        { label: "Finding", text: "Possible moisture intrusion — source to be confirmed" },
      ],
    },
    {
      id: "F-009",
      title: "Distribution board labelling incomplete",
      system: "Electrical",
      location: "Utility · Electrical panel",
      summary: "Four circuits are unlabelled and load distribution could not be fully verified during inspection.",
      severity: "MEDIUM",
      confidence: { band: "HIGH", basis: "Directly observed at the panel" },
      verification: "INSPECTOR_OBSERVED",
      issue: "ISSUE_IDENTIFIED",
      estimate: { min: 3_000, max: 7_000 },
      professionalReview: "COMPLETED",
      recommendation: "Electrician validation before occupancy",
      evidence: photos(["EV-028", "EV-029", "DOC-006"], "Inspector photograph", 20),
      conclusionChain: [
        { label: "Observation", text: "Four unlabelled circuits at the distribution board" },
        { label: "Finding", text: "Load distribution could not be fully verified" },
      ],
    },
    {
      id: "F-021",
      title: "Balcony sealant deterioration",
      system: "Exterior",
      location: "Living room balcony",
      summary: "Perimeter sealant shows age-related cracking with no current evidence of active leakage.",
      severity: "LOW",
      confidence: { band: "HIGH", basis: "Directly observed; no active leak at inspection time" },
      verification: "INSPECTOR_OBSERVED",
      issue: "REMEDIATION_RECOMMENDED",
      estimate: { min: 8_000, max: 12_000 },
      professionalReview: "NOT_REQUIRED",
      recommendation: "Plan preventive maintenance",
      evidence: photos(["EV-072", "EV-073", "EV-074", "EV-075"], "Inspector photograph", 50),
      conclusionChain: [
        { label: "Observation", text: "Cracked perimeter sealant" },
        { label: "Finding", text: "Preventive maintenance due; no active leakage observed" },
      ],
    },
  ],
  actions: [
    { order: 1, title: "Moisture specialist review", timing: "Before commitment", type: "Professional opinion" },
    { order: 2, title: "Electrical load validation", timing: "Before occupancy", type: "Recommendation" },
    { order: 3, title: "Completion certificate review", timing: "During legal review", type: "Professional opinion" },
    { order: 4, title: "Balcony sealant maintenance", timing: "Within 6 months", type: "Platform estimate" },
  ],
  basis:
    "This report reflects evidence available on 24 January 2026. Cost ranges are indicative and exclude concealed conditions, taxes and scope changes. Document review is not a title guarantee. Obtain qualified professional and legal advice before commitment.",
};

export const samplePropertyWorkspace: PropertyWorkspace = {
  isSample: true,
  lastUpdated: "2026-01-24T10:42:00+05:30",
  property: {
    id: SAMPLE_PROPERTY_ID,
    title: "3 BHK Apartment",
    location: "Indore, Madhya Pradesh",
    type: "Apartment",
  },
  report: sampleReport,
  records: buildSampleRecords(sampleReport.findings),
};
