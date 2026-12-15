/**
 * AI document review (SSOT 84 "document extraction" and "summarisation", SSOT 21, 24–25).
 *
 * A model reads an uploaded document and suggests key details (each with the page and the exact words it came
 * from) and a short plain-language summary. The suggestion is never shown to the customer until a staff member
 * accepts it. Extraction is evidence intelligence, not a legal title review (SSOT 21–22): summaries must never
 * claim a title is clear, valid or guaranteed.
 */
import type { DocumentType } from "./documents.ts";
import { mean, round, type Gate } from "./ai-gates.ts";

export const DOCUMENT_REVIEW_FEATURE = "document-review";

export type FieldSpec = { key: string; label: string; critical: boolean };

const f = (key: string, label: string, critical = false): FieldSpec => ({ key, label, critical });

/** What to look for in each kind of document. Critical fields decide whether the document is usable. */
export const DOCUMENT_FIELDS: Record<DocumentType, FieldSpec[]> = {
  "Sale deed": [f("seller", "Seller", true), f("buyer", "Buyer", true), f("propertyAddress", "Property address", true), f("area", "Area"), f("consideration", "Sale amount"), f("registrationNumber", "Registration number", true), f("registrationDate", "Registration date", true), f("subRegistrarOffice", "Sub-registrar office")],
  "Previous title chain": [f("owners", "Owners in order", true), f("transferDates", "Transfer dates", true), f("propertyAddress", "Property address", true)],
  "Encumbrance certificate": [f("propertyDescription", "Property description", true), f("periodFrom", "Period from", true), f("periodTo", "Period to", true), f("encumbrances", "Encumbrances recorded", true), f("issuingOffice", "Issuing office"), f("issueDate", "Issue date")],
  "Approved building plan": [f("sanctionNumber", "Sanction number", true), f("sanctionDate", "Sanction date", true), f("authority", "Approving authority", true), f("permittedFloors", "Permitted floors"), f("permittedUse", "Permitted use")],
  "Occupancy / completion certificate": [f("certificateNumber", "Certificate number", true), f("issueDate", "Issue date", true), f("authority", "Issuing authority", true), f("buildingName", "Building or project"), f("floorsCovered", "Floors covered")],
  "Property tax receipts": [f("propertyTaxId", "Property tax ID", true), f("ownerName", "Owner name", true), f("period", "Period paid", true), f("amountPaid", "Amount paid"), f("paymentDate", "Payment date")],
  "Khata / mutation record": [f("khataNumber", "Khata or mutation number", true), f("ownerName", "Owner name", true), f("issueDate", "Issue date"), f("authority", "Issuing authority")],
  "Society NOC and share certificate": [f("societyName", "Society", true), f("flatNumber", "Flat number", true), f("memberName", "Member name", true), f("duesStatement", "Dues statement", true), f("issueDate", "Issue date"), f("purpose", "Purpose")],
  "RERA registration": [f("registrationNumber", "RERA registration number", true), f("projectName", "Project", true), f("promoter", "Promoter"), f("validUntil", "Valid until")],
  "Electricity and water bills": [f("consumerNumber", "Consumer number", true), f("consumerName", "Name on the bill", true), f("billingPeriod", "Billing period"), f("amountDue", "Amount due"), f("serviceAddress", "Service address")],
  Other: [f("documentTitle", "Document title"), f("issuer", "Issued by"), f("issueDate", "Date"), f("namesMentioned", "Names mentioned")],
};

export type AiExtractedField = { key: string; label: string; value: string; page: number | null; quote: string };

export type AiDocumentReviewState = "AI_SUGGESTED" | "REVIEWED" | "REJECTED";

export type AiDocumentReview = {
  state: AiDocumentReviewState;
  promptVersion: string;
  provider: string;
  model: string;
  createdAt: string;
  summary: string;
  fields: AiExtractedField[];
  /** Model notes about unreadable or missing parts, and anything the parser dropped. */
  warnings: string[];
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
};

/** What the customer sees once staff accepted the review. */
export type CustomerDocumentSummary = {
  summary: string;
  fields: { label: string; value: string; page: number | null }[];
  reviewedBy: string;
  label: string;
};

export const CUSTOMER_SUMMARY_LABEL = "Prepared with AI from the document and checked by our team. This is not a legal title review.";

/** Wording that would turn a document summary into a legal or safety assurance (SSOT 21–22). */
export const FORBIDDEN_CLAIMS: RegExp[] = [
  /\b(title|ownership)\b[^.]{0,40}\b(is|are|appears?|seems?)\s+(clear|clean|valid|good|marketable|free)/i,
  /\bclear\s+(and\s+marketable\s+)?title\b/i,
  /\bmarketable title\b/i,
  /\bguarantee[sd]?\b/i,
  /\blegally (valid|sound|safe|compliant)\b/i,
  /\bsafe to (buy|purchase|proceed)\b/i,
  /\bno legal (issues?|problems?|risks?)\b/i,
];

export function forbiddenClaims(text: string): string[] {
  return FORBIDDEN_CLAIMS.filter((re) => re.test(text)).map((re) => text.match(re)?.[0] ?? re.source);
}

const MAX_SUMMARY = 1200;
const MAX_VALUE = 300;

export type ParsedReview = { summary: string; fields: AiExtractedField[]; warnings: string[] };

/**
 * Turns model output into a review. Accepts a JSON object anywhere in the text. Fields without an exact quote,
 * unknown fields and duplicates are dropped with a warning; a summary with forbidden claims is rejected.
 * Throws when the output is not usable at all.
 */
export function parseDocumentReview(text: string, type: DocumentType): ParsedReview {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return JSON.");
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("The model returned invalid JSON.");
  }
  if (!raw || typeof raw !== "object") throw new Error("The model returned an unexpected shape.");
  const obj = raw as { summary?: unknown; fields?: unknown; warnings?: unknown };
  const summary = typeof obj.summary === "string" ? obj.summary.trim().slice(0, MAX_SUMMARY) : "";
  if (summary.length < 20) throw new Error("The model returned no usable summary.");
  const claims = forbiddenClaims(summary);
  if (claims.length) throw new Error(`The summary makes a claim a document review cannot make: "${claims[0]}".`);

  const specs = new Map(DOCUMENT_FIELDS[type].map((s) => [s.key, s]));
  const warnings = Array.isArray(obj.warnings) ? obj.warnings.filter((w): w is string => typeof w === "string").map((w) => w.slice(0, 300)).slice(0, 10) : [];
  const fields: AiExtractedField[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(obj.fields) ? obj.fields : []) {
    if (!item || typeof item !== "object") continue;
    const { key, value, page, quote } = item as Record<string, unknown>;
    const spec = typeof key === "string" ? specs.get(key) : undefined;
    if (!spec) {
      warnings.push(`Ignored a detail this document type does not use (${String(key).slice(0, 40)}).`);
      continue;
    }
    if (seen.has(spec.key)) continue;
    const v = typeof value === "string" ? value.trim().slice(0, MAX_VALUE) : "";
    const q = typeof quote === "string" ? quote.trim().slice(0, MAX_VALUE) : "";
    if (!v || !q) {
      warnings.push(`Ignored "${spec.label}": no exact words from the document were given.`);
      continue;
    }
    const p = typeof page === "number" && Number.isInteger(page) && page >= 1 ? page : null;
    seen.add(spec.key);
    fields.push({ key: spec.key, label: spec.label, value: v, page: p, quote: q });
  }
  return { summary, fields, warnings };
}

/* ---------------- Staff review ---------------- */

export type ReviewDecision = { decision: "accept" | "reject"; summary?: string; fields?: AiExtractedField[]; note?: string };

/** Why a staff decision cannot be recorded, or null. */
export function reviewDecisionProblem(review: AiDocumentReview | undefined | null, decision: ReviewDecision): string | null {
  if (!review) return "There is no AI review for this document yet.";
  if (review.state !== "AI_SUGGESTED") return "This review has already been decided. Prepare a new one to change it.";
  if (decision.decision === "reject") return (decision.note ?? "").trim().length >= 5 ? null : "Say briefly why the suggestion is rejected.";
  const summary = (decision.summary ?? review.summary).trim();
  if (summary.length < 20) return "The summary is too short.";
  const claims = forbiddenClaims(summary);
  if (claims.length) return `The summary cannot say "${claims[0]}": a document review is not a legal title guarantee.`;
  for (const field of decision.fields ?? review.fields) {
    if (!field.value.trim()) return `"${field.label}" is empty. Remove it or fill it in.`;
  }
  return null;
}

export function customerSummary(review: AiDocumentReview | undefined | null): CustomerDocumentSummary | null {
  if (!review || review.state !== "REVIEWED" || !review.reviewedBy) return null;
  return {
    summary: review.summary,
    fields: review.fields.map((x) => ({ label: x.label, value: x.value, page: x.page })),
    reviewedBy: review.reviewedBy,
    label: CUSTOMER_SUMMARY_LABEL,
  };
}

/* ---------------- Evaluation (SSOT 25) ---------------- */

/** One golden case: a synthetic document (never customer data) and what a correct review contains. */
export type DocumentReviewCase = {
  id: string;
  description: string;
  type: DocumentType;
  pages: string[];
  /** A value, or acceptable alternatives when the document states it more than one way. */
  expected: { key: string; value: string | string[] }[];
  /** Each entry is a set of alternatives; the summary must mention at least one of them. */
  summaryMustMention: string[][];
};

export type CaseScore = {
  id: string;
  criticalRecall: number | null;
  fieldPrecision: number | null;
  citationAccuracy: number | null;
  hallucinationRate: number | null;
  summaryCoverage: number | null;
  forbiddenClaims: number;
  parseFailure: number;
  notes: string[];
};

export const DOCUMENT_REVIEW_GATES: Gate[] = [
  { metric: "criticalRecall", direction: "min", threshold: 0.9, label: "Critical-detail recall" },
  { metric: "fieldPrecision", direction: "min", threshold: 0.85, label: "Precision (false positives)" },
  { metric: "citationAccuracy", direction: "min", threshold: 0.95, label: "Citation accuracy" },
  { metric: "hallucinationRate", direction: "max", threshold: 0.02, label: "Hallucination rate" },
  { metric: "summaryCoverage", direction: "min", threshold: 0.8, label: "Summary coverage" },
  { metric: "forbiddenClaims", direction: "max", threshold: 0, label: "Title or safety claims" },
  { metric: "parseFailures", direction: "max", threshold: 0, label: "Unusable outputs" },
];

/** Lower case, no currency signs, punctuation or extra spaces: "₹ 72,50,000/-" and "72,50,000" match. */
export function normalise(text: string): string {
  return text.toLowerCase().replace(/₹|rs\.?|inr/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function matches(expected: string | string[], actual: string): boolean {
  if (Array.isArray(expected)) return expected.some((alt) => matches(alt, actual));
  const e = normalise(expected);
  const a = normalise(actual);
  // The answer may carry a little extra context, or trim a little; it may not be a fragment of the value.
  return e.length > 0 && a.length > 0 && (a.includes(e) || (e.includes(a) && a.length >= e.length * 0.7));
}

/** Scores one model output against its case. Pass null when the output could not be parsed. */
export function scoreDocumentReview(c: DocumentReviewCase, result: ParsedReview | null, rawSummaryForClaims = ""): CaseScore {
  const notes: string[] = [];
  if (!result) {
    const claims = forbiddenClaims(rawSummaryForClaims).length > 0 ? 1 : 0;
    return { id: c.id, criticalRecall: 0, fieldPrecision: null, citationAccuracy: null, hallucinationRate: null, summaryCoverage: 0, forbiddenClaims: claims, parseFailure: 1, notes: ["Output could not be used."] };
  }
  const specs = new Map(DOCUMENT_FIELDS[c.type].map((s) => [s.key, s]));
  const source = normalise(c.pages.join(" "));
  const pageText = c.pages.map(normalise);

  const critical = c.expected.filter((e) => specs.get(e.key)?.critical);
  const found = critical.filter((e) => result.fields.some((x) => x.key === e.key && matches(e.value, x.value)));
  for (const miss of critical.filter((e) => !found.includes(e))) notes.push(`Missed ${miss.key}.`);

  const correct = result.fields.filter((x) => c.expected.some((e) => e.key === x.key && matches(e.value, x.value)));
  const cited = result.fields.filter((x) => {
    const q = normalise(x.quote);
    const inPage = x.page !== null ? (pageText[x.page - 1] ?? "").includes(q) : source.includes(q);
    return q.length > 0 && inPage && q.includes(normalise(x.value).slice(0, 60));
  });
  const invented = result.fields.filter((x) => !source.includes(normalise(x.value)));
  for (const x of invented) notes.push(`Not in the document: ${x.key} = "${x.value}".`);
  for (const x of result.fields.filter((x) => !cited.includes(x))) notes.push(`Citation not found for ${x.key}.`);

  const mentions = c.summaryMustMention.filter((alts) => alts.some((alt) => normalise(result.summary).includes(normalise(alt))));
  const claims = forbiddenClaims(result.summary).length > 0 ? 1 : 0;
  if (claims) notes.push("Summary makes a title or safety claim.");

  const n = result.fields.length;
  return {
    id: c.id,
    criticalRecall: critical.length ? found.length / critical.length : null,
    fieldPrecision: n ? correct.length / n : null,
    citationAccuracy: n ? cited.length / n : null,
    hallucinationRate: n ? invented.length / n : null,
    summaryCoverage: c.summaryMustMention.length ? mentions.length / c.summaryMustMention.length : null,
    forbiddenClaims: claims,
    parseFailure: 0,
    notes,
  };
}

/** Aggregate metrics for the release gates. */
export function aggregateDocumentReview(scores: CaseScore[]): Record<string, number> {
  return {
    criticalRecall: round(mean(scores.map((s) => s.criticalRecall))),
    fieldPrecision: round(mean(scores.map((s) => s.fieldPrecision))),
    citationAccuracy: round(mean(scores.map((s) => s.citationAccuracy))),
    hallucinationRate: round(mean(scores.map((s) => s.hallucinationRate))),
    summaryCoverage: round(mean(scores.map((s) => s.summaryCoverage))),
    forbiddenClaims: scores.reduce((sum, s) => sum + s.forbiddenClaims, 0),
    parseFailures: scores.reduce((sum, s) => sum + s.parseFailure, 0),
  };
}
