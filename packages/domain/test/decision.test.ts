import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, decisionInputProblems, emptyDecisionInputs, loanInterest, MIN_COMPARABLES, withDecision, type DecisionInputs } from "../src/decision.ts";
import type { PropertyWorkspace } from "../src/property.ts";
import { samplePropertyWorkspace } from "../src/sample/sample-property.ts";
import { readFileSync } from "node:fs";

const TODAY = "2026-12-20";
const AT = "2026-12-20T10:00:00Z";

/** The sample report as a real report would arrive: no ownership figures, no asking price. */
const report: PropertyWorkspace = {
  ...samplePropertyWorkspace,
  isSample: false,
  records: {
    ...samplePropertyWorkspace.records,
    costs: { ...samplePropertyWorkspace.records.costs, ownership: [], negotiation: { ...samplePropertyWorkspace.records.costs.negotiation, askingPrice: null, comparableCount: null, comparableRange: null, indicativeRange: null } },
  },
};

const full = (over: Partial<DecisionInputs> = {}): DecisionInputs => ({
  ...emptyDecisionInputs(),
  askingPrice: 1_00_00_000,
  stampDutyPercent: 6,
  registrationInr: 30_000,
  legalFeesInr: 40_000,
  societyChargesInr: 50_000,
  maintenancePerMonthInr: 5_000,
  insurancePerYearInr: 8_000,
  ...over,
});

test("without a price nothing is totalled and the price is the first unknown", () => {
  const d = decide(report, emptyDecisionInputs(), TODAY, AT);
  assert.equal(d.cashNow, null);
  assert.equal(d.fiveYearTotal, null);
  assert.equal(d.negotiation.status, "NEED_PRICE");
  assert.match(d.unknowns[0] ?? "", /price/i);
  assert.equal(d.confidence.band, "LOW");
  assert.match(d.record.decision, /Add the price/);
});

test("cash now adds the price, the buyer's costs and near-term repairs; optional spend is shown but not counted", () => {
  const d = decide(report, full({ interiors: { min: 5_00_000, max: 8_00_000 } }), TODAY, AT);
  const repairs = report.records.costs.lines.filter((l) => l.timing !== "Within 5 years");
  const repairsMin = repairs.reduce((s, l) => s + l.range.min, 0);
  const repairsMax = repairs.reduce((s, l) => s + l.range.max, 0);
  const fixed = 1_00_00_000 + 6_00_000 + 30_000 + 40_000 + 50_000;
  assert.deepEqual(d.cashNow, { min: fixed + repairsMin, max: fixed + repairsMax });
  assert.ok(d.lines.some((l) => l.label === "Interiors" && l.optional));
  assert.ok(d.excluded.includes("Interiors (optional)"));
  assert.deepEqual(d.fiveYearRunning, { min: 5_000 * 60 + 8_000 * 5, max: 5_000 * 60 + 8_000 * 5 });
  assert.deepEqual(d.fiveYearTotal, { min: (d.cashNow?.min ?? 0) + d.fiveYearRunning.min, max: (d.cashNow?.max ?? 0) + d.fiveYearRunning.max });
});

test("every line says what it is and where it came from", () => {
  const d = decide(report, full(), TODAY, AT);
  const price = d.lines.find((l) => l.label.startsWith("Purchase price"));
  assert.equal(price?.kind, "FACT");
  assert.equal(price?.source, "YOU_PROVIDED");
  const repairs = d.lines.find((l) => l.label === "Repairs in the first six months");
  assert.equal(repairs?.kind, "ESTIMATE");
  assert.equal(repairs?.source, "PLATFORM_ESTIMATE");
  assert.match(repairs?.basis ?? "", /not a quote/);
});

test("an accepted quote replaces the estimate for its finding; an unaccepted quote is not a cost", () => {
  const line = report.records.costs.lines[0];
  assert.ok(line?.findingId);
  const w: PropertyWorkspace = {
    ...report,
    records: {
      ...report.records,
      costs: {
        ...report.records.costs,
        lines: [
          ...report.records.costs.lines,
          { ...line, source: "VENDOR_QUOTE", range: { min: 1, max: 1 } },
          { ...line, source: "ACCEPTED_QUOTE", range: { min: 25_000, max: 25_000 } },
        ],
      },
    },
  };
  const before = decide(report, full(), TODAY, AT).cashNow;
  const after = decide(w, full(), TODAY, AT).cashNow;
  assert.ok(before && after);
  assert.equal(after.max - before.max, 25_000 - line.range.max);
  assert.equal(after.min - before.min, 25_000 - line.range.min);
});

test("missing inputs are unknowns, never typical values", () => {
  const d = decide(report, { ...emptyDecisionInputs(), askingPrice: 50_00_000 }, TODAY, AT);
  assert.ok(d.unknowns.some((u) => /Stamp duty/.test(u)));
  assert.ok(d.unknowns.some((u) => /maintenance/i.test(u)));
  assert.equal(d.lines.filter((l) => /Stamp|Registration|maintenance|insurance/i.test(l.label)).length, 0);
  assert.equal(d.confidence.band === "HIGH", false);
  assert.ok(d.nextActions.some((a) => /stamp duty/i.test(a.text)));
});

test("not-assessed systems and missing documents are listed as unknowns", () => {
  const w: PropertyWorkspace = { ...report, report: { ...report.report, systems: [...report.report.systems, { system: "Structure", coverage: "NOT_ACCESSIBLE", issueCount: 0, note: "", tone: "blue" }] } };
  const d = decide(w, full(), TODAY, AT);
  assert.ok(d.unknowns.some((u) => /not accessible/.test(u) && /Not assessed is not passed/.test(u)));
  assert.ok(d.unknowns.some((u) => /completion/i.test(u)));
});

test("the negotiation range needs enough comparables and is never above the asking price", () => {
  const comps = (n: number, price = 98_00_000) => Array.from({ length: n }, (_, k) => ({ price: price + k * 1_00_000, areaSqft: 1_000, date: "2026-09-01", source: "Registry extract" }));
  const few = decide(report, full({ comparables: comps(MIN_COMPARABLES - 1) }), TODAY, AT);
  assert.equal(few.negotiation.status, "NEED_COMPARABLES");
  assert.equal(few.negotiation.indicativeRange, null);
  const ok = decide(report, full({ areaSqft: 1_000, comparables: comps(4) }), TODAY, AT);
  assert.equal(ok.negotiation.status, "AVAILABLE");
  assert.equal(ok.negotiation.sizeAdjusted, true);
  const r = ok.negotiation.indicativeRange;
  assert.ok(r && r.max <= 1_00_00_000 && r.min <= r.max);
  assert.equal(r?.min, 98_00_000 - ok.negotiation.remediation.max);
  assert.notEqual(ok.negotiation.confidence.band, "HIGH");
  const below = decide(report, full({ askingPrice: 50_00_000, comparables: comps(4) }), TODAY, AT);
  assert.equal(below.negotiation.status, "PRICE_AT_OR_BELOW_RANGE");
});

test("old or unsized comparables give low confidence", () => {
  const comps = Array.from({ length: 3 }, () => ({ price: 1_00_00_000, areaSqft: null, date: "2024-01-01", source: "Broker" }));
  const d = decide(report, full({ comparables: comps }), TODAY, AT);
  assert.equal(d.negotiation.confidence.band, "LOW");
  assert.match(d.negotiation.formula, /Not adjusted for size/);
});

test("loan interest follows the standard instalment formula", () => {
  const { emi, interest } = loanInterest({ amountInr: 50_00_000, annualRatePercent: 9, years: 20 }, 60);
  assert.ok(Math.abs(emi - 44_986) <= 1, String(emi));
  assert.ok(interest > 21_00_000 && interest < 22_00_000, String(interest));
  assert.equal(loanInterest({ amountInr: 12_000, annualRatePercent: 0, years: 1 }, 60).interest, 0);
  const d = decide(report, full({ loan: { amountInr: 80_00_000, annualRatePercent: 9, years: 20 } }), TODAY, AT);
  assert.ok(d.ownFundsNow && d.cashNow && d.ownFundsNow.min === d.cashNow.min - 80_00_000);
  assert.ok(d.lines.some((l) => l.label.startsWith("Loan interest") && l.horizon === "FIVE_YEAR"));
});

test("the decision record carries the rules version, inputs, evidence and who reviewed what", () => {
  const d = decide(report, full(), TODAY, AT);
  assert.match(d.record.rulesVersion, /^decision-rules-/);
  assert.ok(d.record.inputs.some((i) => i.label === "Asking price"));
  assert.ok(d.record.evidence.length > 0);
  assert.match(d.record.humanReview, /not reviewed by a person/);
  assert.equal(d.record.computedAt, AT);
});

test("withDecision fills the report's cost view for every existing screen", () => {
  const d = decide(report, full(), TODAY, AT);
  const costs = withDecision(report.records.costs, d);
  assert.equal(costs.negotiation.askingPrice, 1_00_00_000);
  assert.ok(costs.ownership.some((o) => o.horizon === "FIVE_YEAR"));
  assert.equal(costs.lines, report.records.costs.lines);
});

test("input checks", () => {
  assert.deepEqual(decisionInputProblems(full(), TODAY), []);
  assert.ok(decisionInputProblems(full({ askingPrice: -1 }), TODAY).length);
  assert.ok(decisionInputProblems(full({ stampDutyPercent: 120 }), TODAY).length);
  assert.ok(decisionInputProblems(full({ loan: { amountInr: 2_00_00_000, annualRatePercent: 9, years: 20 } }), TODAY).some((p) => /more than the price/.test(p)));
  assert.ok(decisionInputProblems(full({ comparables: [{ price: 1, areaSqft: null, date: "2027-01-01", source: "x" }] }), TODAY).some((p) => /future/.test(p)));
  assert.ok(decisionInputProblems(full({ interiors: { min: 9, max: 1 } }), TODAY).length);
});

test("the shared form round-trips and reports what to fix", async () => {
  const { formToInputs, inputsToForm, parseAmount } = await import("../src/decision.ts");
  const i = full({ loan: { amountInr: 50_00_000, annualRatePercent: 8.5, years: 20 }, interiors: { min: 1, max: 2 }, comparables: [{ price: 99_00_000, areaSqft: 1_000, date: "2026-10-01", source: "Registry" }] });
  assert.deepEqual(formToInputs(inputsToForm(i), TODAY), { inputs: i, problems: [] });
  assert.equal(parseAmount("₹1,25,000"), 125000);
  assert.ok(Number.isNaN(parseAmount("12 lakh") ?? 0));
  const f = inputsToForm(null);
  assert.deepEqual(formToInputs(f, TODAY).problems, []);
  assert.ok(formToInputs({ ...f, loanAmount: "100" }, TODAY).problems.some((p) => /Loan/.test(p)));
  assert.ok(formToInputs({ ...f, interiorsMin: "5" }, TODAY).problems.some((p) => /both/.test(p)));
  assert.ok(formToInputs({ ...f, askingPrice: "abc" }, TODAY).problems.some((p) => /Asking price: enter a number/.test(p)));
  assert.equal(formToInputs({ ...f, comparables: [{ price: "", areaSqft: "", date: "", source: "" }] }, TODAY).inputs.comparables.length, 0);
});

/** Shared with property-service (Java): written by vectors/make-decision.mjs. */
const shared = JSON.parse(readFileSync(new URL("./vectors/decision.json", import.meta.url), "utf8")) as {
  workspaces: Record<string, PropertyWorkspace>;
  cases: { name: string; workspace: string; inputs: DecisionInputs; today: string; computedAt: string; decision: ReturnType<typeof decide>; costs: unknown }[];
  problems: { name: string; inputs: DecisionInputs; expected: string[] }[];
};
for (const c of shared.cases) {
  test(`shared case: ${c.name}`, () => {
    const w = shared.workspaces[c.workspace] as PropertyWorkspace;
    const d = decide(w, c.inputs, c.today, c.computedAt);
    assert.deepEqual(d, c.decision);
    assert.deepEqual(withDecision(w.records.costs, d), c.costs);
  });
}
for (const c of shared.problems) test(`shared problems: ${c.name}`, () => assert.deepEqual(decisionInputProblems(c.inputs, TODAY), c.expected));
