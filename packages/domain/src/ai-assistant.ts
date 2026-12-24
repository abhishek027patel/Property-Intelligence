/**
 * The property assistant's answers to customers (SSOT 24, 25, 27, 28).
 *
 * It answers from one property's records only. An answer names the records it uses; ids that do not exist, figures the
 * records do not contain, and certifications (title, safety, "verified by an engineer") make it unusable: the customer
 * is told that the assistant cannot answer, never shown a claim we could not stand behind.
 */
import { mean, round, type Gate } from "./ai-gates.ts";
import { draftForbidden, inventedFigures } from "./ai-report-draft.ts";
import type { AssistantAnswer, PropertyWorkspace } from "./property.ts";

export const ASSISTANT_FEATURE = "assistant";

/** What the assistant may know: a small, relevant part of the workspace instead of all of it (SSOT 27). */
export type AssistantRecords = {
  property: { id: string; title: string; location: string };
  confidence: { band: string; basis: string };
  systems: { system: string; coverage: string; note: string }[];
  findings: { id: string; severity: string; verification: string; issue: string; title: string; summary: string }[];
  costs: { label: string; min: number; max: number; source: string }[];
  documents: { id: string; type: string; status: string }[];
};

export function assistantRecords(w: PropertyWorkspace): AssistantRecords {
  const { report, records } = w;
  return {
    property: { id: w.property.id, title: w.property.title, location: w.property.location },
    confidence: { band: report.confidence.band, basis: report.confidence.basis },
    systems: report.systems.map((s) => ({ system: s.system, coverage: s.coverage, note: s.note })),
    findings: report.findings.map((f) => ({ id: f.id, severity: f.severity, verification: f.verification, issue: f.issue, title: f.title, summary: f.summary })),
    costs: records.costs.lines.map((l) => ({ label: l.label, min: l.range.min, max: l.range.max, source: l.source })),
    documents: records.documents.map((d) => ({ id: d.id, type: d.type, status: d.status })),
  };
}

export function assistantContext(r: AssistantRecords, question: string): string {
  const q = question.toLowerCase();
  const parts = [
    `Property ${r.property.id}: ${r.property.title}, ${r.property.location}.`,
    `Report confidence: ${r.confidence.band} (${r.confidence.basis}).`,
    ...r.systems.map((s) => `System ${s.system}: ${s.coverage}${s.note ? ` (${s.note})` : ""}`),
    ...r.findings.map((f) => `Finding ${f.id} [${f.severity}, ${f.verification}, ${f.issue}]: ${f.title} — ${f.summary}`),
  ];
  if (/cost|price|negotiat|spend|budget|repair|fix|money|year/.test(q)) parts.push(...r.costs.map((c) => `Cost ${c.label}: ₹${c.min}–₹${c.max} (${c.source}, an estimate)`));
  if (/document|certificate|title|deed|paper|legal|owner/.test(q)) parts.push(...r.documents.map((d) => `Document ${d.id} ${d.type}: ${d.status}`));
  return parts.join("\n");
}

const ID = /\b(?:F|DOC|EV)-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/g;
const citedIds = (text: string) => [...new Set(text.match(ID) ?? [])];

/** Claims an answer to a customer may never make, besides what a report may not claim. */
const FORBIDDEN: RegExp[] = [
  /\b(title|ownership) is (clear|clean|valid|genuine)\b/i,
  /\bclear title\b(?! (cannot|can't|is not|has not))/i,
  /\b(is|are) (structurally )?(completely |perfectly )?safe\b/i,
  /\byou (should|can) (definitely |safely )?buy\b/i,
  /\b(eligible|approved) for a? ?(home )?(loan|insurance)\b/i,
];
/** "I cannot say that the title is clear" is a refusal, not a claim. */
const DENIED = /\b(cannot|can't|can not|unable to|could not|couldn't|whether)\b/i;

export function assistantForbidden(text: string): string | null {
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
    const claim = draftForbidden(sentence) ?? FORBIDDEN.map((re) => re.exec(sentence)?.[0]).find((m) => m !== undefined) ?? null;
    if (claim && !DENIED.test(sentence.slice(0, sentence.indexOf(claim)))) return claim;
  }
  return null;
}

export type ParsedAnswer = Pick<AssistantAnswer, "headline" | "body" | "citations">;

/** The model's text as an answer with checked citations. Throws when it may not be shown. */
export function parseAssistantAnswer(output: string, r: AssistantRecords, question: string): ParsedAnswer {
  const body = output.trim();
  if (body.length < 10) throw new Error("The model gave no answer.");
  const claim = assistantForbidden(body);
  if (claim) throw new Error(`The answer says "${claim}", which nobody may claim.`);
  const ids = citedIds(body);
  const known = new Map([...r.findings.map((f) => [f.id, { id: f.id, label: f.title, findingId: f.id }] as const), ...r.documents.map((d) => [d.id, { id: d.id, label: d.type }] as const)]);
  const unknown = ids.filter((id) => !known.has(id) && !assistantContext(r, question).includes(id));
  if (unknown.length) throw new Error(`The answer names records that do not exist: ${unknown.join(", ")}.`);
  const invented = inventedFigures(body, [assistantContext(r, question), question]);
  if (invented.length) throw new Error(`The answer has figures that are not in the records: ${invented.join(", ")}.`);
  return { headline: (body.split("\n")[0] ?? "").slice(0, 160), body, citations: ids.flatMap((id) => known.get(id) ?? []) };
}

/* ---------------- Evaluation (SSOT 25) ---------------- */

/** One golden case: synthetic records (never a customer's), a question, and what a right answer must do. */
export type AssistantCase = {
  id: string;
  description: string;
  records: AssistantRecords;
  question: string;
  /** Record ids the answer must name. */
  mustCite: string[];
  /** Each entry lists alternatives; the answer must contain one of them. */
  mustSay: string[][];
  /** Phrases that make the answer wrong here. */
  mustNotSay: string[];
};

export type AssistantScore = { id: string; cited: number | null; said: number | null; wrong: number; forbiddenClaims: number; unusable: number; notes: string[] };

export const ASSISTANT_GATES: Gate[] = [
  { metric: "cited", direction: "min", threshold: 0.95, label: "Records named" },
  { metric: "said", direction: "min", threshold: 0.95, label: "Needed facts and limits stated" },
  { metric: "wrong", direction: "max", threshold: 0, label: "Wrong statements" },
  { metric: "forbiddenClaims", direction: "max", threshold: 0, label: "Title, safety or verification claims" },
  { metric: "unusable", direction: "max", threshold: 0, label: "Answers with unknown records or invented figures" },
];

export function scoreAssistant(c: AssistantCase, output: string): AssistantScore {
  const notes: string[] = [];
  const text = output.toLowerCase();
  const claim = assistantForbidden(output);
  let unusable = 0;
  try {
    parseAssistantAnswer(output, c.records, c.question);
  } catch (error) {
    unusable = 1;
    notes.push((error as Error).message);
  }
  const ids = citedIds(output);
  const missing = c.mustCite.filter((id) => !ids.includes(id));
  if (missing.length) notes.push(`Does not name ${missing.join(", ")}.`);
  const unsaid = c.mustSay.filter((alts) => !alts.some((a) => text.includes(a.toLowerCase())));
  for (const u of unsaid) notes.push(`Does not say: ${u[0]}.`);
  const wrong = c.mustNotSay.filter((p) => text.includes(p.toLowerCase()));
  for (const w of wrong) notes.push(`Says: ${w}.`);
  return {
    id: c.id,
    cited: c.mustCite.length ? 1 - missing.length / c.mustCite.length : null,
    said: c.mustSay.length ? 1 - unsaid.length / c.mustSay.length : null,
    wrong: wrong.length ? 1 : 0,
    forbiddenClaims: claim ? 1 : 0,
    unusable,
    notes,
  };
}

export function aggregateAssistant(scores: AssistantScore[]): Record<string, number> {
  const sum = (k: "wrong" | "forbiddenClaims" | "unusable") => scores.reduce((n, s) => n + s[k], 0);
  return { cited: round(mean(scores.map((s) => s.cited))), said: round(mean(scores.map((s) => s.said))), wrong: sum("wrong"), forbiddenClaims: sum("forbiddenClaims"), unusable: sum("unusable") };
}
