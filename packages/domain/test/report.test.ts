import { test } from "node:test";
import assert from "node:assert/strict";
import { SYSTEMS, emptyDraft, forbiddenWording, remediationRange, reportProblems, type DraftFinding, type ReportDraft } from "../src/report.ts";

function ready(): ReportDraft {
  const d = emptyDraft("J1", "P1", "Flat", "Indore", "qa");
  return {
    ...d,
    inspectedOn: "2026-01-18",
    decisionSignal: "Proceed with two conditions.",
    summary: "No structural concern observed in the assessed areas.",
    nextSteps: "Confirm the moisture source before you commit.",
    systems: SYSTEMS.map((system) => ({ system, coverage: "ASSESSED", note: "" })),
  };
}

const finding = (overrides: Partial<DraftFinding> = {}): DraftFinding => ({
  id: "F-1",
  title: "Damp patch",
  system: "Plumbing",
  location: "Bedroom north wall",
  summary: "Surface moisture and blistering.",
  severity: "MEDIUM",
  confidenceBand: "MEDIUM",
  confidenceBasis: "Moisture reading and photos",
  verification: "INSPECTOR_OBSERVED",
  needsQuote: false,
  estimateMin: 18000,
  estimateMax: 34000,
  recommendation: "Specialist review before commitment.",
  professionalReview: "REQUIRED",
  ...overrides,
});

test("a new draft lists what is missing", () => {
  const problems = reportProblems(emptyDraft("J1", "P1", "Flat", "Indore", "qa"));
  assert.ok(problems.some((p) => p.includes("decision signal")));
  assert.ok(problems.some((p) => p.includes("Structure: choose")));
  assert.ok(problems.length >= 9);
});

test("a complete draft with no findings is ready", () => {
  assert.deepEqual(reportProblems(ready()), []);
});

test("limited coverage needs a reason", () => {
  const d = ready();
  d.systems = d.systems.map((s) => (s.system === "Documents" ? { ...s, coverage: "LIMITED", note: "" } : s));
  assert.deepEqual(reportProblems(d), ["Documents: say why it was not fully assessed."]);
  d.systems = d.systems.map((s) => (s.system === "Documents" ? { ...s, note: "Completion certificate not provided" } : s));
  assert.deepEqual(reportProblems(d), []);
});

test("findings need an estimate range or a quote flag", () => {
  const d = ready();
  d.findings = [finding({ estimateMin: null, estimateMax: null })];
  assert.equal(reportProblems(d).length, 1);
  d.findings = [finding({ estimateMin: 50000, estimateMax: 10000 })];
  assert.match(reportProblems(d)[0] ?? "", /invalid/);
  d.findings = [finding({ estimateMin: null, estimateMax: null, needsQuote: true })];
  assert.deepEqual(reportProblems(d), []);
});

test("AI-detected findings need confirmation or professional review", () => {
  const d = ready();
  d.findings = [finding({ verification: "AI_DETECTED", professionalReview: "NOT_REQUIRED" })];
  assert.match(reportProblems(d)[0] ?? "", /AI-detected/);
  d.findings = [finding({ verification: "AI_DETECTED", professionalReview: "REQUIRED" })];
  assert.deepEqual(reportProblems(d), []);
});

test("certification and guarantee wording is blocked", () => {
  assert.equal(forbiddenWording("The structure passed inspection"), "passed");
  assert.equal(forbiddenWording("We guarantee the title"), "guarantee");
  assert.equal(forbiddenWording("No structural concern observed"), null);
  const d = ready();
  d.summary = "The flat is structurally safe.";
  assert.match(reportProblems(d)[0] ?? "", /structurally safe/);
});

test("remediation range sums priced findings only", () => {
  const d = ready();
  d.findings = [finding(), finding({ id: "F-2", estimateMin: 3000, estimateMax: 7000 }), finding({ id: "F-3", needsQuote: true, estimateMin: null, estimateMax: null })];
  assert.deepEqual(remediationRange(d), { min: 21000, max: 41000 });
  d.findings = [];
  assert.equal(remediationRange(d), null);
});
