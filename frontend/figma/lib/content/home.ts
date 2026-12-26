/**
 * Homepage content. Copy follows the approved Figma homepage; figures in demo panels are
 * illustrative sample data and are labelled as such in the UI (SSOT 129.5: no fake certainty).
 */

export const INTAKE_PATH = "/properties/new";

export const navLinks = [
  { href: "#platform", label: "Platform" },
  { href: "#report", label: "Health Report" },
  { href: "#passport", label: "Passport" },
  { href: "#pricing", label: "Pricing" },
  { href: "/properties/PI-IND-2026-000184/report", label: "Sample report" },
] as const;

/** Principles, not statistics: the hero must not show invented performance numbers. */
export const heroProofPoints = [
  { value: "Evidence-linked", label: "Every finding" },
  { value: "Human-reviewed", label: "Every report" },
  { value: "Independent", label: "Assessment" },
] as const;

export const capabilities = [
  {
    title: "Condition intelligence",
    text: "Understand structure, electrical, plumbing, finishes and safety through evidence-led assessment.",
    marker: "6 areas",
  },
  {
    title: "Document intelligence",
    text: "Collect and organise documents, flag gaps, and route legal questions to qualified professionals.",
    marker: "Gaps",
  },
  {
    title: "Cost intelligence",
    text: "Translate condition into repair ranges, ownership outlook and negotiation points.",
    marker: "₹ ranges",
  },
  {
    title: "Property Passport",
    text: "Preserve inspections, documents, repairs and maintenance as a living property record.",
    marker: "Lifelong",
  },
] as const;

export const howItWorks = [
  { step: "01", title: "Bring the property", text: "Begin with an address, listing, Property ID or document." },
  { step: "02", title: "Build the evidence", text: "Add documents, photographs and an independent inspection." },
  { step: "03", title: "Generate intelligence", text: "Connect findings, risks, costs and what is still unknown." },
  { step: "04", title: "Decide and act", text: "Proceed, negotiate, repair, transform or preserve the history." },
] as const;

export const sampleReport = {
  coverage: "5 / 6",
  coverageNote: "Areas assessed · 1 limited",
  heading: "Proceed with two conditions.",
  summary:
    "No structural concern observed in the assessed areas. Confirm the moisture source and validate electrical load before you commit.",
  findings: [
    { severity: "High", title: "Moisture ingress", cost: "₹48k–₹72k" },
    { severity: "Medium", title: "Electrical validation", cost: "₹8k–₹16k" },
  ],
} as const;

export const sampleEvidence = [
  { id: "EV-042", title: "Moisture reading", status: "Inspector observed" },
  { id: "DOC-018", title: "Society complaint", status: "Document" },
  { id: "EV-049", title: "Sealant fatigue", status: "Inspector observed" },
  { id: "AI-012", title: "Shared-cause analysis", status: "AI · needs review" },
] as const;

export const sampleCosts = {
  remediation: "₹2.4–3.3L",
  remediationNote: "Estimate range · excludes intrusive testing",
  lines: [
    { label: "Waterproofing", share: "26%", value: "₹72k" },
    { label: "Electrical", share: "17%", value: "₹48k" },
    { label: "Plumbing", share: "31%", value: "₹86k" },
    { label: "Finishes", share: "19%", value: "₹54k" },
  ],
  fiveYear: "₹1.46–1.52Cr",
  fiveYearNote: "Price + stamp duty & registration + repairs + expected upkeep",
} as const;

export const samplePassportEvents = [
  { year: "2025", title: "Property acquired" },
  { year: "2025", title: "Repairs completed" },
  { year: "2026", title: "Electrical serviced" },
  { year: "2027", title: "Condition review" },
] as const;

export const trustPrinciples = [
  { title: "Source attribution", text: "Every finding links to its evidence, author and date." },
  { title: "Visible uncertainty", text: "Confidence, gaps, limitations and assumptions stay explicit." },
  { title: "Professional review", text: "Consequential conclusions pass through qualified human review." },
  { title: "No transaction bias", text: "Inspectors are not paid more for finding more work. Referral fees are disclosed." },
  { title: "Controlled access", text: "Sensitive documents follow your consent and permissions." },
  { title: "Honest limits", text: "Not assessed never means passed. Document review is not a title guarantee." },
] as const;

/**
 * Launch prices (the defaults in packages/domain; admins change them in Settings). Owner Passport cannot be booked yet.
 * Price points remain a Phase 0 test (SSOT 138.2).
 */
export const pricingPlans = [
  {
    title: "Digital Review",
    price: "₹2,499",
    text: "Property context, document organisation and early risk signals. No site visit. Not open yet.",
    cta: null,
  },
  {
    title: "Inspection + Report",
    price: "₹8,999",
    text: "Independent site inspection, evidence, cost ranges and a decision brief.",
    cta: "Get Health Report",
    featured: true,
  },
  {
    title: "Owner Passport",
    price: "₹1,999 / year",
    text: "Living record for documents, repairs, maintenance and warranties. Not open yet.",
    cta: null,
  },
] as const;

export const faqs = [
  {
    q: "What is a Property Health Report?",
    a: "A decision-ready assessment of a property's condition, documents, risks and likely repair costs — with the evidence behind each finding and a clear list of what was not assessed.",
  },
  {
    q: "Is this a home inspection service?",
    a: "It includes an independent inspection, and connects what was found to costs, next steps and a permanent Property Passport.",
  },
  {
    q: "Can I use it for a resale apartment?",
    a: "Yes. Resale homes are our first focus. You can bring a property from any portal, broker, seller or your own network.",
  },
  {
    q: "Does the report guarantee title or structural safety?",
    a: "No. We organise and review documents for gaps, but title opinions need a qualified lawyer. Structural observations are visual unless specialist testing is ordered, and are reviewed by a qualified engineer.",
  },
  {
    q: "What happens after I buy?",
    a: "Your report becomes the baseline for a living Property Passport: repairs, maintenance, warranties and future changes.",
  },
] as const;
