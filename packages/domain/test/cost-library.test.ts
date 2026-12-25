import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cityOf, costItemProblems, estimateFromItem, itemsFor, type CostItem, type CostItemInput } from "../src/cost-library.ts";
import { publishWorkspace } from "../src/publish.ts";

const input: CostItemInput = {
  title: "Socket replacement", system: "Electrical", unit: "point", minPerUnit: 350, maxPerUnit: 900, cities: [],
  assumptions: "standard modular fitting and testing", exclusions: "rewiring", confidence: "MEDIUM", source: "3 vendor quotes, Indore, Nov 2026", active: true,
};
const item: CostItem = { ...input, id: "COST-1", updatedAt: "2026-11-30T10:00:00Z", updatedBy: "Asha" };

test("items need a real range, assumptions, exclusions and a source", () => {
  assert.deepEqual(costItemProblems(input), []);
  assert.match(costItemProblems({ ...input, minPerUnit: 900, maxPerUnit: 900 }).join(), /range, not one figure/);
  assert.match(costItemProblems({ ...input, minPerUnit: 1000 }).join(), /low rate is above/);
  assert.match(costItemProblems({ ...input, assumptions: "" }).join(), /assumes/);
  assert.match(costItemProblems({ ...input, exclusions: "" }).join(), /excludes/);
  assert.match(costItemProblems({ ...input, source: "" }).join(), /comes from/);
});

test("an estimate is a rounded-out range with its full basis and never a quote", () => {
  const e = estimateFromItem(item, 3, "Indore");
  assert.ok("range" in e);
  assert.deepEqual(e.range, { min: 1000, max: 3000 });
  assert.match(e.basis, /cost library: Socket replacement, 3 point/);
  assert.match(e.basis, /Medium confidence; source: 3 vendor quotes/);
  assert.match(e.basis, /rates updated 2026-11-30/);
  assert.match(e.basis, /Assumes standard modular fitting and testing\. Excludes rewiring\./);
  assert.match(e.basis, /Not a quote\.$/);
  assert.deepEqual(estimateFromItem(item, 0, "Indore"), { problem: "Enter a quantity above zero." });
  assert.match(JSON.stringify(estimateFromItem({ ...item, unit: "job" }, 2, "Indore")), /whole job/);
});

test("items for a finding: active, same system, the city's own rates first", () => {
  const all: CostItem[] = [
    item,
    { ...item, id: "COST-2", title: "Socket replacement (Pune)", cities: ["Pune"] },
    { ...item, id: "COST-3", title: "Old rate", active: false },
    { ...item, id: "COST-4", title: "Leak repair", system: "Plumbing" },
  ];
  assert.deepEqual(itemsFor(all, "Electrical", "pune").map((i) => i.id), ["COST-2", "COST-1"]);
  assert.deepEqual(itemsFor(all, "Electrical", "Indore").map((i) => i.id), ["COST-1"]);
  assert.equal(cityOf("Indore, Madhya Pradesh"), "Indore");
});

test("the estimate basis is published with priced findings only", () => {
  const draft = {
    jobId: "J", propertyId: "P", propertyTitle: "Flat", location: "Indore", inspectedOn: "2026-12-01", decisionSignal: "Proceed with conditions.",
    summary: "Summary", nextSteps: "Next", basis: "Basis", version: 3, updatedAt: "2026-12-01T00:00:00Z", updatedBy: "Asha",
    systems: [{ system: "Electrical" as const, coverage: "ASSESSED" as const, note: "" }],
    findings: [
      { id: "F-1", title: "Loose socket", system: "Electrical" as const, location: "Kitchen", summary: "Loose.", severity: "MEDIUM" as const, confidenceBand: "HIGH" as const, confidenceBasis: "Seen", verification: "INSPECTOR_OBSERVED" as const, needsQuote: false, estimateMin: 1000, estimateMax: 3000, estimateBasis: "Platform estimate from the cost library. Not a quote.", recommendation: "Fix", professionalReview: "NOT_REQUIRED" as const },
      { id: "F-2", title: "Board", system: "Electrical" as const, location: "Utility", summary: "Unlabelled.", severity: "LOW" as const, confidenceBand: "HIGH" as const, confidenceBasis: "Seen", verification: "INSPECTOR_OBSERVED" as const, needsQuote: true, estimateMin: null, estimateMax: null, estimateBasis: "stale text", recommendation: "Quote", professionalReview: "NOT_REQUIRED" as const },
    ],
  };
  const ws = publishWorkspace({ draft, property: { id: "P", title: "Flat", location: "Indore", type: "Apartment" }, evidence: [], deliveredAt: "2026-12-02T00:00:00Z", inspectorLabel: "Asha" });
  const [priced, quote] = ws.report.findings;
  assert.equal(priced?.estimateBasis, "Platform estimate from the cost library. Not a quote.");
  assert.equal(quote?.estimateBasis, undefined, "no basis without an estimate");
});

/** Shared with document-service (Python): written by vectors/make-costs.mjs. */
const shared = JSON.parse(readFileSync(new URL("./vectors/costs.json", import.meta.url), "utf8")) as { problems: { name: string; item: CostItemInput; expected: string[] }[] };
for (const c of shared.problems) test(`shared case: ${c.name}`, () => assert.deepEqual(costItemProblems(c.item), c.expected));
