// Writes decision.json: what decide() and withDecision() make of reports and purchase figures. Run it after a change to the
// rules; property-service (Java) has to give the same.
//   node packages/domain/test/vectors/make-decision.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { decide, decisionInputProblems, emptyDecisionInputs, withDecision } from "../../src/decision.ts";
import { sampleDecision, sampleDecisionInputs } from "../../src/sample/sample-decision.ts";

const today = "2026-12-20", computedAt = "2026-12-20T10:00:00.000Z";
const full = JSON.parse(readFileSync(new URL("../../../../backend/monolith/src/fixtures/sample-workspace.json", import.meta.url), "utf8"));
// Only what the rules read, so the file stays small.
const slim = (w) => ({ isSample: w.isSample, report: { issuedAt: w.report.issuedAt, reviewerLabel: w.report.reviewerLabel, confidence: w.report.confidence, decisionSignal: w.report.decisionSignal, systems: w.report.systems,
  findings: w.report.findings.map(({ id, title, severity, estimate, professionalReview }) => ({ id, title, severity, estimate, professionalReview })), actions: w.report.actions }, records: { missingDocuments: w.records.missingDocuments, costs: w.records.costs } });
const sample = slim(full);
const [f] = sample.report.findings, line = (o) => ({ label: "Repaint", range: { min: 9600, max: 19500 }, source: "PLATFORM_ESTIMATE", timing: "Within 5 years", ...o });
const costs = { ...sample.records.costs, ownership: [], negotiation: { ...sample.records.costs.negotiation, askingPrice: null, comparableCount: null, comparableRange: null, indicativeRange: null } };
const workspaces = {
  sample,
  real: { ...sample, isSample: false, records: { ...sample.records, costs } },
  quotes: { ...sample, isSample: false, report: { ...sample.report, confidence: { band: "HIGH", basis: "6 of 6 systems fully assessed" }, systems: [], actions: [], findings: [{ ...f, id: "F-1", severity: "LOW", estimate: null, professionalReview: "NOT_REQUIRED" }] },
    records: { missingDocuments: sample.records.missingDocuments.slice(0, 1), costs: { ...costs, lines: [line({ findingId: "F-1" }), line({ findingId: "F-1", source: "ACCEPTED_QUOTE", range: { min: 12000, max: 12000 } }), line({ findingId: "F-1", source: "VENDOR_QUOTE", range: { min: 1, max: 2 } }), line({ source: "ACTUAL_COST", timing: "Before occupancy" })] } } },
  empty: { ...sample, isSample: false, report: { ...sample.report, systems: [], actions: [], findings: [] }, records: { missingDocuments: [], costs: { ...costs, lines: [] } } },
};
const base = { ...sampleDecisionInputs, furniture: { min: 1.5, max: 2.25 } };
const sale = { price: 5000000, areaSqft: null, date: "2024-01-31", source: "Broker" };
const cases = [
  ["nothing entered", "real", emptyDecisionInputs()],
  ["everything entered", "real", base],
  ["an agreed price, no loan, sales without a size", "real", { ...base, agreedPrice: 11250000, loan: null, brokeragePercent: null, comparables: [sale, sale, { ...sale, price: 5100000 }] }],
  ["asking far above the sales", "real", { ...base, askingPrice: 99900000 }],
  ["asking below what the sales leave", "empty", { ...base, askingPrice: 1000 , loan: null }],
  ["two sales", "quotes", { ...base, comparables: base.comparables.slice(0, 2) }],
  ["one sale, quotes and actual costs", "quotes", { ...base, stampDutyPercent: 5.55, comparables: [sale] }],
  ["only the agreed price", "quotes", { ...emptyDecisionInputs(), agreedPrice: 7654321.5 }],
  ["a loan without interest, for one year", "empty", { ...base, loan: { amountInr: 1000001, annualRatePercent: 0, years: 1 } }],
].map(([name, workspace, inputs]) => {
  const w = workspaces[workspace], decision = decide(w, inputs, today, computedAt);
  return { name, workspace, inputs, today, computedAt, decision, costs: withDecision(w.records.costs, decision) };
});
cases.push({ name: "the sample property", workspace: "sample", inputs: sampleDecisionInputs, today: sample.report.issuedAt, computedAt: `${sample.report.issuedAt}T00:00:00Z`, decision: sampleDecision(sample), costs: withDecision(sample.records.costs, sampleDecision(sample)) });
const problems = [
  ["fine", base], ["a price of nothing", { ...base, askingPrice: 0, agreedPrice: 0 }], ["ranges the wrong way round", { ...base, interiors: { min: 2, max: 1 }, furniture: { min: 9, max: 8 } }],
  ["a loan above the price", { ...base, loan: { ...base.loan, amountInr: 11800001 } }], ["a sale in the future", { ...base, comparables: [sale, { ...sale, date: "2026-12-21" }] }],
  ["too much of everything", { ...base, askingPrice: 1e12, areaSqft: 1e6, registrationInr: 1e12, legalFeesInr: 1e12, societyChargesInr: 1e12, insurancePerYearInr: 1e12, maintenancePerMonthInr: 1e12, comparables: [{ ...sale, price: 1e12, areaSqft: 1e6 }] }],
].map(([name, inputs]) => ({ name, inputs, expected: decisionInputProblems(inputs, today) }));
writeFileSync(new URL("./decision.json", import.meta.url), `${JSON.stringify({ workspaces, cases, problems }, null, 1)}\n`);
writeFileSync(new URL("../../../../backend/microservices/property-service/src/main/resources/sample-decision.json", import.meta.url), `${JSON.stringify(sampleDecisionInputs, null, 2)}\n`);
