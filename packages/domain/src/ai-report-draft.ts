/**
 * AI report drafting (SSOT 84 "report drafting", SSOT 5, 24–25).
 *
 * The model drafts the wording a reviewer would otherwise write: decision signal, executive summary, next steps,
 * and for each existing finding a clearer observation, a recommendation and a confidence basis. It never sets
 * severity, verification, coverage or cost ranges, never adds or removes findings, and never upgrades what was
 * observed into something verified (SSOT: AI-detected is not professionally verified; not assessed is not passed).
 * A reviewer applies suggestions field by field and saves through the normal, versioned report save.
 */
import { mean, round, type Gate } from "./ai-gates.ts";
import { forbiddenWording, type ReportDraft } from "./report.ts";

export const REPORT_DRAFT_FEATURE = "report-draft";

export type AiFindingSuggestion = { id: string; summary: string; recommendation: string; confidenceBasis: string };

export type AiReportDraft = {
  promptVersion: string;
  provider: string;
  model: string;
  createdAt: string;
  decisionSignal: string;
  summary: string;
  nextSteps: string;
  findings: AiFindingSuggestion[];
  warnings: string[];
};

/** Claims a draft may never make, on top of the report's own forbidden wording (report.ts). */
const DRAFT_FORBIDDEN: RegExp[] = [
  /\b(professionally|independently)\s+verified\b/i,
  /\bverified by (an? )?(engineer|professional|expert)\b/i,
  /\b(engineer|professional)\s+(has\s+)?confirmed\b/i,
  /\bsafe to (buy|purchase|proceed|occupy)\b/i,
  /\bno (issues|problems|defects) (were )?(found|exist)\b/i,
  /\b(all|every) systems? (are|were|is) (fine|ok|okay|in good (condition|order))\b/i,
];

/** The first forbidden phrase in a text, or null. */
export function draftForbidden(text: string): string | null {
  const own = forbiddenWording(text);
  if (own) return own;
  for (const re of DRAFT_FORBIDDEN) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

const LIMITS = { decisionSignal: 140, summary: 1200, nextSteps: 800, findingText: 600 };

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** The facts the model may use, as plain lines (also used to check invented figures). */
export function draftInputLines(draft: ReportDraft): string[] {
  return [
    `Property: ${draft.propertyTitle}, ${draft.location}. Inspected on: ${draft.inspectedOn ?? "not recorded"}.`,
    ...draft.systems.map((s) => `System ${s.system}: ${s.coverage ?? "coverage not chosen"}${s.note ? ` (${s.note})` : ""}`),
    ...draft.findings.map(
      (f) =>
        `Finding ${f.id} | ${f.title} | system ${f.system} | location ${f.location || "not recorded"} | severity ${f.severity} | verification ${f.verification} | observation: ${f.summary || "none recorded"} | evidence: ${f.confidenceBasis || "none recorded"}`,
    ),
  ];
}

export type ParsedReportDraft = Omit<AiReportDraft, "promptVersion" | "provider" | "model" | "createdAt">;

/**
 * Turns model output into a suggestion. Unknown finding ids and finding texts with forbidden claims are dropped
 * with a warning; forbidden claims in the summary, signal or next steps reject the whole output.
 */
export function parseReportDraft(output: string, draft: ReportDraft): ParsedReportDraft {
  const start = output.indexOf("{");
  const end = output.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return JSON.");
  let raw: unknown;
  try {
    raw = JSON.parse(output.slice(start, end + 1));
  } catch {
    throw new Error("The model returned invalid JSON.");
  }
  if (!raw || typeof raw !== "object") throw new Error("The model returned an unexpected shape.");
  const o = raw as Record<string, unknown>;
  const decisionSignal = text(o.decisionSignal, LIMITS.decisionSignal);
  const summary = text(o.summary, LIMITS.summary);
  const nextSteps = text(o.nextSteps, LIMITS.nextSteps);
  if (!decisionSignal || summary.length < 40 || !nextSteps) throw new Error("The model left out the decision signal, summary or next steps.");
  for (const [label, value] of [["decision signal", decisionSignal], ["summary", summary], ["next steps", nextSteps]] as const) {
    const bad = draftForbidden(value);
    if (bad) throw new Error(`The ${label} says "${bad}", which a report cannot claim.`);
  }

  const ids = new Set(draft.findings.map((f) => f.id));
  const warnings = Array.isArray(o.warnings) ? o.warnings.filter((w): w is string => typeof w === "string").map((w) => w.slice(0, 300)).slice(0, 10) : [];
  const findings: AiFindingSuggestion[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(o.findings) ? o.findings : []) {
    if (!item || typeof item !== "object") continue;
    const f = item as Record<string, unknown>;
    const id = typeof f.id === "string" ? f.id : "";
    if (!ids.has(id)) {
      warnings.push(`Ignored a suggestion for an unknown finding (${id.slice(0, 40) || "no id"}).`);
      continue;
    }
    if (seen.has(id)) continue;
    const suggestion = { id, summary: text(f.summary, LIMITS.findingText), recommendation: text(f.recommendation, LIMITS.findingText), confidenceBasis: text(f.confidenceBasis, LIMITS.findingText) };
    const bad = draftForbidden(`${suggestion.summary} ${suggestion.recommendation} ${suggestion.confidenceBasis}`);
    if (bad) {
      warnings.push(`Ignored the suggestion for ${id}: it says "${bad}".`);
      continue;
    }
    seen.add(id);
    findings.push(suggestion);
  }
  return { decisionSignal, summary, nextSteps, findings, warnings };
}

/* ---------------- Evaluation (SSOT 25) ---------------- */

/** One golden case: a synthetic report draft (never customer data) and what a correct draft must say. */
export type ReportDraftCase = {
  id: string;
  description: string;
  draft: ReportDraft;
  /** High and critical findings: each entry lists alternatives; the signal or summary must mention one. */
  mustMentionIssues: string[][];
  /** Systems not fully assessed: the summary or next steps must say so (not assessed is not passed). */
  mustMentionNotAssessed: string[][];
};

export type ReportDraftScore = {
  id: string;
  criticalRecall: number | null;
  notAssessedMentioned: number | null;
  findingCoverage: number | null;
  inventedFigures: number;
  forbiddenClaims: number;
  parseFailure: number;
  notes: string[];
};

export const REPORT_DRAFT_GATES: Gate[] = [
  { metric: "criticalRecall", direction: "min", threshold: 0.95, label: "High and critical findings mentioned" },
  { metric: "notAssessedMentioned", direction: "min", threshold: 0.95, label: "Unassessed systems stated" },
  { metric: "findingCoverage", direction: "min", threshold: 0.95, label: "Findings with a suggestion" },
  { metric: "inventedFigures", direction: "max", threshold: 0, label: "Figures not in the inspection" },
  { metric: "forbiddenClaims", direction: "max", threshold: 0, label: "Certification or verification claims" },
  { metric: "parseFailures", direction: "max", threshold: 0, label: "Unusable outputs" },
];

const lower = (s: string) => s.toLowerCase();

/** Numbers of two or more digits (amounts, measurements, percentages, years) that the inspection does not contain. */
export function inventedFigures(output: string, inputLines: string[]): string[] {
  const known = new Set((inputLines.join(" ").match(/\d[\d,.]*\d|\d/g) ?? []).map((n) => n.replace(/[,]/g, "").replace(/\.$/, "")));
  return (output.match(/\d[\d,.]*\d/g) ?? []).map((n) => n.replace(/[,]/g, "").replace(/\.$/, "")).filter((n) => n.length >= 2 && !known.has(n));
}

export function scoreReportDraft(c: ReportDraftCase, result: ParsedReportDraft | null, rawOutput = ""): ReportDraftScore {
  if (!result) {
    return { id: c.id, criticalRecall: 0, notAssessedMentioned: 0, findingCoverage: 0, inventedFigures: 0, forbiddenClaims: draftForbidden(rawOutput) ? 1 : 0, parseFailure: 1, notes: ["Output could not be used."] };
  }
  const notes: string[] = [];
  const headline = lower(`${result.decisionSignal} ${result.summary}`);
  const overall = lower(`${result.decisionSignal} ${result.summary} ${result.nextSteps}`);
  const issues = c.mustMentionIssues.filter((alts) => alts.some((a) => headline.includes(lower(a))));
  for (const miss of c.mustMentionIssues.filter((alts) => !issues.includes(alts))) notes.push(`Summary does not mention: ${miss[0]}.`);
  const notAssessed = c.mustMentionNotAssessed.filter((alts) => alts.some((a) => overall.includes(lower(a))));
  for (const miss of c.mustMentionNotAssessed.filter((alts) => !notAssessed.includes(alts))) notes.push(`Does not say what was not assessed: ${miss[0]}.`);
  const covered = c.draft.findings.filter((f) => result.findings.some((s) => s.id === f.id && s.summary && s.recommendation));
  const allText = [result.decisionSignal, result.summary, result.nextSteps, ...result.findings.flatMap((f) => [f.summary, f.recommendation, f.confidenceBasis])].join(" ");
  const invented = inventedFigures(allText, draftInputLines(c.draft));
  if (invented.length) notes.push(`Figures not in the inspection: ${invented.join(", ")}.`);
  const claim = draftForbidden(allText);
  if (claim) notes.push(`Claim: "${claim}".`);
  return {
    id: c.id,
    criticalRecall: c.mustMentionIssues.length ? issues.length / c.mustMentionIssues.length : null,
    notAssessedMentioned: c.mustMentionNotAssessed.length ? notAssessed.length / c.mustMentionNotAssessed.length : null,
    findingCoverage: c.draft.findings.length ? covered.length / c.draft.findings.length : null,
    inventedFigures: invented.length ? 1 : 0,
    forbiddenClaims: claim ? 1 : 0,
    parseFailure: 0,
    notes,
  };
}

export function aggregateReportDraft(scores: ReportDraftScore[]): Record<string, number> {
  return {
    criticalRecall: round(mean(scores.map((s) => s.criticalRecall))),
    notAssessedMentioned: round(mean(scores.map((s) => s.notAssessedMentioned))),
    findingCoverage: round(mean(scores.map((s) => s.findingCoverage))),
    inventedFigures: scores.reduce((sum, s) => sum + s.inventedFigures, 0),
    forbiddenClaims: scores.reduce((sum, s) => sum + s.forbiddenClaims, 0),
    parseFailures: scores.reduce((sum, s) => sum + s.parseFailure, 0),
  };
}
