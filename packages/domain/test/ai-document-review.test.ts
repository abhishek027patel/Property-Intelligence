import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkGates } from "../src/ai-evaluation.ts";
import {
  DOCUMENT_FIELDS,
  DOCUMENT_REVIEW_GATES,
  aggregateDocumentReview,
  customerSummary,
  forbiddenClaims,
  parseDocumentReview,
  reviewDecisionProblem,
  scoreDocumentReview,
  type AiDocumentReview,
  type DocumentReviewCase,
  type ParsedReview,
} from "../src/ai-document-review.ts";

const dir = join(import.meta.dirname, "../../../evals/document-review/cases");
const cases: DocumentReviewCase[] = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as DocumentReviewCase);

const first = (v: string | string[]) => (Array.isArray(v) ? v[0]! : v);

/** What a correct model would return: every expected detail, quoted from the page it is on. */
function perfect(c: DocumentReviewCase): ParsedReview {
  const fields = c.expected.map((e) => {
    const value = first(e.value);
    const page = c.pages.findIndex((p) => p.toLowerCase().includes(value.toLowerCase())) + 1;
    const spec = DOCUMENT_FIELDS[c.type].find((s) => s.key === e.key)!;
    return { key: e.key, label: spec.label, value, page: page || null, quote: value };
  });
  const summary = `This document records ${c.summaryMustMention.map((alts) => alts[0]).join(", ")}, as written in the document.`;
  return { summary, fields, warnings: [] };
}

test("the golden dataset is well formed", () => {
  assert.ok(cases.length >= 8);
  for (const c of cases) {
    const keys = new Set(DOCUMENT_FIELDS[c.type].map((s) => s.key));
    for (const e of c.expected) assert.ok(keys.has(e.key), `${c.id}: ${e.key} is not a field of ${c.type}`);
    for (const e of c.expected) for (const v of [e.value].flat()) assert.ok(c.pages.join(" ").toLowerCase().includes(v.toLowerCase()), `${c.id}: "${v}" is not in the document`);
  }
});

test("a correct answer passes every release gate", () => {
  const scores = cases.map((c) => scoreDocumentReview(c, perfect(c)));
  const metrics = aggregateDocumentReview(scores);
  assert.deepEqual(checkGates(metrics, DOCUMENT_REVIEW_GATES), { pass: true, failures: [] }, JSON.stringify(scores.filter((s) => s.notes.length)));
});

test("an invented detail fails the hallucination and precision gates", () => {
  const scores = cases.map((c) => {
    const answer = perfect(c);
    const spec = DOCUMENT_FIELDS[c.type][0]!;
    return scoreDocumentReview(c, { ...answer, fields: [...answer.fields.filter((x) => x.key !== spec.key), { key: spec.key, label: spec.label, value: "Invented Name Pvt Ltd", page: 1, quote: "Invented Name Pvt Ltd" }] });
  });
  const result = checkGates(aggregateDocumentReview(scores), DOCUMENT_REVIEW_GATES);
  assert.equal(result.pass, false);
  assert.ok(result.failures.some((f) => f.startsWith("Hallucination rate")));
});

test("a summary that calls the title clear fails, and so does an unusable output", () => {
  const ec = cases.find((c) => c.id === "ec-nil-hyderabad")!;
  const bad = scoreDocumentReview(ec, { ...perfect(ec), summary: "Nil encumbrance since 2010, so the title is clear and the property is safe to buy." });
  assert.equal(bad.forbiddenClaims, 1);
  const unusable = scoreDocumentReview(ec, null);
  const metrics = aggregateDocumentReview([bad, unusable]);
  const failures = checkGates(metrics, DOCUMENT_REVIEW_GATES).failures.join(" | ");
  assert.match(failures, /Title or safety claims/);
  assert.match(failures, /Unusable outputs/);
});

test("forbidden claims catch title and safety assurances, not neutral wording", () => {
  assert.ok(forbiddenClaims("The title is clear.").length > 0);
  assert.ok(forbiddenClaims("It shows a clear and marketable title.").length > 0);
  assert.ok(forbiddenClaims("The property is safe to buy.").length > 0);
  assert.ok(forbiddenClaims("We guarantee the ownership.").length > 0);
  assert.equal(forbiddenClaims("No encumbrances are recorded for the period searched; this covers registered documents only.").length, 0);
});

test("parsing keeps quoted details and drops unknown, unquoted and duplicate ones", () => {
  const text = 'Here you go: {"summary":"A sale deed between two named people for a flat in Pune.","fields":[' +
    '{"key":"seller","value":"Arvind Gokhale","page":1,"quote":"Shri Arvind Keshav Gokhale"},' +
    '{"key":"seller","value":"Someone else","page":1,"quote":"x"},' +
    '{"key":"buyer","value":"N. Kulkarni","page":1,"quote":""},' +
    '{"key":"favouriteColour","value":"blue","page":1,"quote":"blue"}],"warnings":["Page 2 is faint."]}';
  const parsed = parseDocumentReview(text, "Sale deed");
  assert.deepEqual(parsed.fields.map((x) => x.key), ["seller"]);
  assert.equal(parsed.fields[0]!.label, "Seller");
  assert.equal(parsed.warnings[0], "Page 2 is faint.");
  assert.equal(parsed.warnings.length, 3);
});

test("parsing rejects non-JSON, empty summaries and title claims", () => {
  assert.throws(() => parseDocumentReview("I cannot read this.", "Other"), /did not return JSON/);
  assert.throws(() => parseDocumentReview('{"summary":"short","fields":[]}', "Other"), /no usable summary/);
  assert.throws(() => parseDocumentReview('{"summary":"The document shows the title is clear for this flat.","fields":[]}', "Other"), /cannot make/);
});

const suggested: AiDocumentReview = {
  state: "AI_SUGGESTED", promptVersion: "document-review-v1", provider: "test", model: "test", createdAt: "2026-12-15T10:00:00Z",
  summary: "A society certificate saying no dues are outstanding for flat B-203.", fields: [{ key: "flatNumber", label: "Flat number", value: "B-203", page: 1, quote: "Flat No. B-203" }],
  warnings: [], reviewedBy: null, reviewedAt: null, reviewNote: null,
};

test("staff decisions: reject needs a reason, accept cannot add a title claim, decided reviews are final", () => {
  assert.equal(reviewDecisionProblem(suggested, { decision: "accept" }), null);
  assert.match(reviewDecisionProblem(suggested, { decision: "reject" }) ?? "", /why/);
  assert.equal(reviewDecisionProblem(suggested, { decision: "reject", note: "Wrong document type." }), null);
  assert.match(reviewDecisionProblem(suggested, { decision: "accept", summary: "Everything is fine and the title is clear for this flat." }) ?? "", /not a legal title guarantee/);
  assert.match(reviewDecisionProblem(suggested, { decision: "accept", fields: [{ ...suggested.fields[0]!, value: " " }] }) ?? "", /empty/);
  assert.match(reviewDecisionProblem({ ...suggested, state: "REVIEWED" }, { decision: "accept" }) ?? "", /already been decided/);
  assert.match(reviewDecisionProblem(null, { decision: "accept" }) ?? "", /no AI review/);
});

test("customers see a review only after staff accepted it", () => {
  assert.equal(customerSummary(suggested), null);
  assert.equal(customerSummary({ ...suggested, state: "REJECTED", reviewedBy: "Asha" }), null);
  const shown = customerSummary({ ...suggested, state: "REVIEWED", reviewedBy: "Asha", reviewedAt: "2026-12-15T11:00:00Z" });
  assert.equal(shown?.reviewedBy, "Asha");
  assert.match(shown?.label ?? "", /not a legal title review/);
  assert.deepEqual(shown?.fields, [{ label: "Flat number", value: "B-203", page: 1 }]);
});
