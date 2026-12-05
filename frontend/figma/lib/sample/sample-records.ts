import type { EvidenceRecord, Finding, PropertyRecords } from "@/lib/domain/property";

/**
 * SAMPLE DATA for the workspace sections (evidence, documents, costs, passport, transformation, assistant).
 * Figures are illustrative and kept consistent with the sample Health Report.
 */
export function buildSampleRecords(findings: Finding[]): PropertyRecords {
  const fromFindings: EvidenceRecord[] = findings.flatMap((finding) =>
    finding.evidence.map((item) => ({ ...item, location: finding.location, relatedFindingId: finding.id })),
  );

  const evidence: EvidenceRecord[] = fromFindings.map((item) =>
    item.id === "EV-042"
      ? { ...item, kind: "MEASUREMENT", caption: "North wall moisture reading", reading: { value: "28.4%", label: "Surface moisture" } }
      : item,
  );
  evidence.push(
    {
      id: "EV-081",
      kind: "PHOTO",
      caption: "Exterior facade, north elevation",
      capturedAt: "2026-01-18T11:05:00+05:30",
      capturedBy: "Sample inspector",
      verification: "INSPECTOR_OBSERVED",
      location: "Exterior · North facade",
      relatedFindingId: null,
    },
    {
      id: "AI-012",
      kind: "AI_ANALYSIS",
      caption: "Shared-cause analysis of moisture photos",
      capturedAt: "2026-01-19T09:00:00+05:30",
      capturedBy: "AI assistant",
      verification: "AI_DETECTED",
      location: "Primary bedroom · North wall",
      relatedFindingId: "F-014",
    },
  );

  return {
    evidence,
    documents: [
      {
        id: "DOC-001",
        type: "Registered sale deed",
        status: "MATCHED",
        source: "Seller upload",
        documentDate: "2021-03-14",
        relatedEvent: "Property acquired",
        extraction: "Complete",
        note: "Address and area match the property record. Not a title opinion.",
      },
      {
        id: "DOC-004",
        type: "Approved floor plan",
        status: "SOURCE_CHECKED",
        source: "Seller upload",
        documentDate: "2018-06-22",
        relatedEvent: "Building approval",
        extraction: "Complete",
      },
      {
        id: "DOC-006",
        type: "Electrical installation record",
        status: "EXTRACTED",
        source: "Seller upload",
        documentDate: "2025-02-10",
        relatedEvent: "Electrical upgrade",
        extraction: "Complete",
      },
      {
        id: "DOC-011",
        type: "Society complaint — water seepage",
        status: "ISSUE_IDENTIFIED",
        source: "Society office",
        documentDate: "2023-08-18",
        relatedEvent: "Waterproofing",
        extraction: "Complete",
        note: "Mentions seepage on the north wall during monsoon. Linked to finding F-014.",
      },
      {
        id: "DOC-014",
        type: "Completion certificate",
        status: "INCOMPLETE",
        source: "Seller upload",
        documentDate: null,
        relatedEvent: "Due diligence",
        extraction: "Partial",
        note: "Only page 1 provided. Ask the seller for the full certificate.",
      },
      {
        id: "DOC-016",
        type: "Property tax receipt 2024–25",
        status: "EXPIRED",
        source: "Seller upload",
        documentDate: "2024-07-02",
        relatedEvent: "Ownership records",
        extraction: "Complete",
        note: "The current year's receipt was not provided.",
      },
    ],
    missingDocuments: [
      { type: "Full completion / occupancy certificate", why: "Confirms the building was completed as approved." },
      { type: "Society NOC for transfer", why: "Usually needed before registration in a housing society." },
      { type: "Encumbrance certificate", why: "Your lawyer uses it to check for registered charges. We do not interpret it." },
    ],
    costs: {
      estimateDate: "2026-01-24",
      lines: [
        { label: "Moisture investigation and repair", range: { min: 18_000, max: 34_000 }, source: "PLATFORM_ESTIMATE", findingId: "F-014", timing: "Before commitment" },
        { label: "Electrical panel labelling and load check", range: { min: 3_000, max: 7_000 }, source: "PLATFORM_ESTIMATE", findingId: "F-009", timing: "Before occupancy" },
        { label: "Balcony sealant replacement", range: { min: 8_000, max: 12_000 }, source: "PLATFORM_ESTIMATE", findingId: "F-021", timing: "Within 6 months" },
      ],
      ownership: [
        { label: "Purchase price (asking)", range: { min: 1_18_00_000, max: 1_18_00_000 }, horizon: "CASH_NOW", basis: "Seller's asking price, before negotiation" },
        { label: "Stamp duty and registration", range: { min: 9_00_000, max: 11_00_000 }, horizon: "CASH_NOW", basis: "Sample figure. Rates vary by state and buyer — confirm with your lawyer" },
        { label: "Legal and due diligence", range: { min: 25_000, max: 50_000 }, horizon: "CASH_NOW", basis: "Typical lawyer fees for document review" },
        { label: "Brokerage", range: { min: 0, max: 1_20_000 }, horizon: "CASH_NOW", basis: "Only if a broker is involved" },
        { label: "Immediate repairs", range: { min: 29_000, max: 53_000 }, horizon: "CASH_NOW", basis: "Sum of the three open findings" },
        { label: "Society maintenance", range: { min: 3_60_000, max: 4_80_000 }, horizon: "FIVE_YEAR", basis: "Sample monthly charge × 60 months" },
        { label: "Home insurance", range: { min: 25_000, max: 50_000 }, horizon: "FIVE_YEAR", basis: "Structure and contents cover, indicative" },
        { label: "Preventive maintenance", range: { min: 1_00_000, max: 2_00_000 }, horizon: "FIVE_YEAR", basis: "Painting, sealants, plumbing upkeep" },
        { label: "Kitchen renovation", range: { min: 3_20_000, max: 4_80_000 }, horizon: "FIVE_YEAR", basis: "Only if you choose to renovate (see Transform)", optional: true },
      ],
      excluded: ["Loan interest and processing fees (depend on your loan)", "Furniture and moving", "Concealed conditions found later", "GST on services"],
      negotiation: {
        askingPrice: 1_18_00_000,
        remediation: { min: 29_000, max: 53_000 },
        comparableCount: 6,
        comparableRange: { min: 1_10_00_000, max: 1_16_00_000 },
        indicativeRange: { min: 1_12_00_000, max: 1_15_00_000 },
        confidence: { band: "MEDIUM", basis: "6 sample comparable transactions; condition evidence is moderate" },
        discussionPoints: [
          "Ask the seller to investigate and fix the north-wall moisture before agreement, or adjust the price.",
          "Request electrical panel labelling and a load check before possession.",
          "Ask for the full completion certificate before paying a token amount.",
        ],
      },
    },
    passport: [
      { id: "PE-01", date: "2018-06-22", title: "Building approved", kind: "Construction", verification: "DOCUMENT_RECORDED", provider: null, actualCost: null, documents: ["DOC-004"], evidenceCount: 0, warranty: null },
      { id: "PE-02", date: "2021-03-14", title: "Property acquired", kind: "Transaction", verification: "DOCUMENT_RECORDED", provider: null, actualCost: null, documents: ["DOC-001"], evidenceCount: 0, warranty: null },
      { id: "PE-03", date: "2021-09-01", title: "Kitchen renovation", kind: "Renovation", verification: "OWNER_REPORTED", provider: "Unknown contractor", actualCost: null, documents: [], evidenceCount: 0, warranty: null },
      { id: "PE-04", date: "2023-08-18", title: "Waterproofing after seepage complaint", kind: "Repair", verification: "DOCUMENT_RECORDED", provider: "Society contractor", actualCost: 48_000, documents: ["DOC-011"], evidenceCount: 2, warranty: "Not provided" },
      { id: "PE-05", date: "2025-02-10", title: "Electrical upgrade", kind: "Repair", verification: "DOCUMENT_RECORDED", provider: "Licensed electrician (per record)", actualCost: 62_000, documents: ["DOC-006"], evidenceCount: 3, warranty: "1 year, per invoice" },
      { id: "PE-06", date: "2026-01-18", title: "Independent inspection", kind: "Inspection", verification: "INSPECTOR_OBSERVED", provider: "Property Intelligence (sample)", actualCost: null, documents: [], evidenceCount: 64, warranty: null },
      { id: "PE-07", date: "2026-01-24", title: "Property Health Report issued", kind: "Report", verification: "PROFESSIONALLY_VERIFIED", provider: "Property Intelligence (sample)", actualCost: null, documents: [], evidenceCount: 64, warranty: null },
    ],
    transformations: [
      {
        room: "Kitchen",
        headline: "Improve workflow. Keep the service points.",
        description: "Keep plumbing and electrical points where they are to control cost. Replace cabinets, counter, task lighting and high-wear finishes.",
        estimate: { min: 3_20_000, max: 4_80_000 },
        timeline: "4–6 weeks",
        scopeConfidence: { band: "MEDIUM", basis: "Based on photos; a site survey is needed" },
        linkedFindingId: null,
        prerequisite: "Check the sink wall for leaks during the survey before new cabinets go in.",
        steps: [
          { title: "Condition-led scope", text: "Scope drafted from inspection photos.", status: "Ready" },
          { title: "Design preview", text: "Choose a style and budget to explore options.", status: "Needs input" },
          { title: "Vendor quotes", text: "Quotes from independent kitchen specialists.", status: "Not available yet" },
          { title: "Project timeline", text: "Survey → design → fabrication → install.", status: "Not available yet" },
        ],
      },
      {
        room: "Primary bedroom",
        headline: "Fix the moisture first, then refresh.",
        description: "Resolve the north-wall moisture (F-014), then repair plaster, repaint and add wardrobe storage away from the affected wall.",
        estimate: { min: 1_10_000, max: 1_90_000 },
        timeline: "2–3 weeks after the moisture repair",
        scopeConfidence: { band: "LOW", basis: "Depends on the moisture investigation result" },
        linkedFindingId: "F-014",
        prerequisite: "Moisture source must be confirmed and fixed first (finding F-014).",
        steps: [
          { title: "Moisture repair", text: "Specialist investigation and repair.", status: "Needs input" },
          { title: "Design preview", text: "Explore wall finish and storage options.", status: "Not available yet" },
          { title: "Vendor quotes", text: "Painting and carpentry quotes.", status: "Not available yet" },
          { title: "Project timeline", text: "Starts after moisture repair is verified.", status: "Not available yet" },
        ],
      },
    ],
    assistant: [
      {
        question: "Is this property worth buying?",
        state: "REVIEW_REQUIRED",
        headline: "Worth considering — with three conditions.",
        body: "The assessed areas show no structural concern. Before making an offer, get the moisture source confirmed, have the electrical distribution checked, and obtain the full completion certificate. This is decision support, not a recommendation to buy.",
        citations: [
          { id: "F-014", label: "Possible moisture intrusion", findingId: "F-014" },
          { id: "F-009", label: "Distribution board labelling incomplete", findingId: "F-009" },
          { id: "DOC-014", label: "Completion certificate (incomplete)" },
        ],
        confidence: { band: "MEDIUM", basis: "Moisture source and document gaps are still open" },
        needsProfessionalReview: true,
      },
      {
        question: "Show me the evidence",
        state: "GROUNDED",
        headline: "64 evidence items support this report.",
        body: "Most come from the on-site inspection: photographs, a moisture reading and panel checks. One item is an AI analysis that still needs professional review. Open a finding to see its full evidence chain.",
        citations: [
          { id: "EV-042", label: "North wall moisture reading", findingId: "F-014" },
          { id: "EV-028", label: "Distribution board photo", findingId: "F-009" },
          { id: "EV-072", label: "Balcony sealant photo", findingId: "F-021" },
        ],
        confidence: { band: "HIGH", basis: "Directly from the inspection record" },
        needsProfessionalReview: false,
      },
      {
        question: "What should I negotiate?",
        state: "PARTIAL_EVIDENCE",
        headline: "Three discussion points, backed by findings.",
        body: "Ask for the moisture issue to be fixed or reflected in the price, an electrical check before possession, and the full completion certificate before paying a token. The indicative range of ₹1.12Cr–₹1.15Cr is based on 6 sample comparables. It is not a valuation.",
        citations: [
          { id: "F-014", label: "Possible moisture intrusion", findingId: "F-014" },
          { id: "COSTS", label: "Negotiation view (Costs section)" },
        ],
        confidence: { band: "MEDIUM", basis: "Limited comparable evidence" },
        needsProfessionalReview: false,
      },
      {
        question: "What will this property cost me over 5 years?",
        state: "GROUNDED",
        headline: "Roughly ₹1.32Cr–₹1.39Cr over 5 years, before loan costs.",
        body: "That is the asking price plus stamp duty and registration, legal fees, possible brokerage, immediate repairs, society maintenance, insurance and upkeep. Loan interest, furniture and any renovation are not included.",
        citations: [{ id: "COSTS", label: "Total cost of ownership (Costs section)" }],
        confidence: { band: "MEDIUM", basis: "Stamp duty and maintenance are sample figures" },
        needsProfessionalReview: false,
      },
      {
        question: "Which documents need review?",
        state: "GROUNDED",
        headline: "Two documents and three missing ones.",
        body: "The society seepage complaint (DOC-011) connects to the moisture finding, and the completion certificate (DOC-014) is incomplete. The full completion certificate, the society NOC and an encumbrance certificate were not provided. A lawyer should review title documents.",
        citations: [
          { id: "DOC-011", label: "Society complaint — water seepage" },
          { id: "DOC-014", label: "Completion certificate (incomplete)" },
        ],
        confidence: { band: "HIGH", basis: "Based on the documents received" },
        needsProfessionalReview: true,
      },
    ],
  };
}
