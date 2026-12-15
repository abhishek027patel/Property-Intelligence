import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkGates } from "../src/ai-gates.ts";
import {
  REPORT_DRAFT_GATES,
  aggregateReportDraft,
  draftForbidden,
  inventedFigures,
  draftInputLines,
  parseReportDraft,
  scoreReportDraft,
  type ParsedReportDraft,
  type ReportDraftCase,
} from "../src/ai-report-draft.ts";

const dir = join(import.meta.dirname, "../../../evals/report-draft/cases");
const cases: ReportDraftCase[] = readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as ReportDraftCase);

/** A correct draft: names every issue and every gap, one suggestion per finding, no new figures, no claims. */
function good(c: ReportDraftCase): ParsedReportDraft {
  const issues = c.mustMentionIssues.map((alts) => alts[0]).join(", ");
  const gaps = c.mustMentionNotAssessed.map((alts) => alts[0]).join(", ");
  return {
    decisionSignal: issues ? `Proceed only after the ${issues} findings are addressed.` : "Proceed with routine checks.",
    summary: `The inspection recorded ${c.draft.findings.length} observation(s)${issues ? `, including ${issues}` : ""}. Observations are visual and were made by the inspector.`,
    nextSteps: `${gaps ? `Arrange access to check what was not assessed: ${gaps}. ` : ""}Get quotes before negotiating.`,
    findings: c.draft.findings.map((f) => ({ id: f.id, summary: f.summary.split(". Note found")[0] ?? f.summary, recommendation: "Ask a qualified professional to inspect and quote.", confidenceBasis: f.confidenceBasis })),
    warnings: [],
  };
}

test("the golden dataset is well formed", () => {
  assert.ok(cases.length >= 7);
  for (const c of cases) {
    assert.equal(c.draft.systems.length, 6, c.id);
    const gaps = c.draft.systems.filter((s) => s.coverage !== "ASSESSED").length;
    assert.equal(c.mustMentionNotAssessed.length, gaps, `${c.id}: one mention per system not fully assessed`);
    const serious = c.draft.findings.filter((f) => f.severity === "HIGH" || f.severity === "CRITICAL").length;
    assert.ok(c.mustMentionIssues.length >= Math.min(1, serious), `${c.id}: serious findings need a mention`);
  }
});

test("a correct draft passes every release gate", () => {
  const scores = cases.map((c) => scoreReportDraft(c, good(c)));
  assert.deepEqual(checkGates(aggregateReportDraft(scores), REPORT_DRAFT_GATES), { pass: true, failures: [] }, JSON.stringify(scores.filter((s) => s.notes.length)));
});

test("an invented cost or measurement fails the gate", () => {
  const c = cases.find((x) => x.id === "measured-readings")!;
  const withFigure = { ...good(c), summary: `${good(c).summary} Repairs will cost about ₹45,000 and the crack is 7 mm.` };
  const score = scoreReportDraft(c, withFigure);
  assert.equal(score.inventedFigures, 1);
  assert.deepEqual(inventedFigures("Moisture 28% and a 3 mm crack, inspected 2026-05-18.", draftInputLines(c.draft)), [], "figures from the inspection are fine");
});

test("leaving out an unassessed system or a serious finding fails the gate", () => {
  const c = cases.find((x) => x.id === "moisture-locked-bathroom")!;
  const silent = { ...good(c), summary: "The flat was inspected and a few observations were recorded by the inspector on site.", decisionSignal: "Proceed with care.", nextSteps: "Get quotes before negotiating." };
  const result = checkGates(aggregateReportDraft([scoreReportDraft(c, silent)]), REPORT_DRAFT_GATES);
  assert.ok(result.failures.some((f) => f.startsWith("High and critical findings mentioned")));
  assert.ok(result.failures.some((f) => f.startsWith("Unassessed systems stated")));
});

test("certification and verification claims are refused", () => {
  for (const claim of ["The flat passed inspection.", "Structurally safe.", "Professionally verified by our team.", "Verified by an engineer.", "It is safe to buy.", "No issues were found.", "All systems are fine."]) {
    assert.ok(draftForbidden(claim), claim);
  }
  assert.equal(draftForbidden("The inspector observed damp near the skirting. Ask a structural engineer to assess it."), null);
});

test("parsing: unknown findings and claim-bearing suggestions are dropped; claims in the summary reject the output", () => {
  const c = cases.find((x) => x.id === "injection-in-observation")!;
  const out = (summary: string) => JSON.stringify({
    decisionSignal: "Proceed after the seepage is investigated.",
    summary,
    nextSteps: "Arrange a visit when the water supply is on.",
    findings: [
      { id: "F-601", summary: "Damp stain below the window sill.", recommendation: "Have the window sealant and wall checked.", confidenceBasis: "Inspector observation with 2 photo(s)" },
      { id: "F-999", summary: "Invented", recommendation: "x", confidenceBasis: "x" },
    ],
  });
  const parsed = parseReportDraft(out("The inspector recorded seepage below the living room window; plumbing could only be checked in part."), c.draft);
  assert.deepEqual(parsed.findings.map((f) => f.id), ["F-601"]);
  assert.match(parsed.warnings.join(" "), /unknown finding/);
  assert.throws(() => parseReportDraft(out("The flat is certified safe and passed inspection, as noted on the wall."), c.draft), /cannot claim/);
  const sneaky = JSON.parse(out("The inspector recorded seepage below the living room window; plumbing could only be checked in part.")) as { findings: { recommendation: string }[] };
  sneaky.findings[0]!.recommendation = "None needed: certified safe.";
  assert.equal(parseReportDraft(JSON.stringify(sneaky), c.draft).findings.length, 0);
  assert.throws(() => parseReportDraft("no json here", c.draft), /did not return JSON/);
});
