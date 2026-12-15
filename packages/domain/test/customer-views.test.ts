import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { PropertyWorkspace } from "../src/property.ts";
import { attentionItems, comparisonRows, compareProblem, dashboardGroups, nextAction, NOT_AVAILABLE, searchEntries, searchIndex, type CustomerJobView, type CustomerPropertyView } from "../src/customer-views.ts";

const sample = JSON.parse(readFileSync(new URL("../../../backend/monolith/src/fixtures/sample-workspace.json", import.meta.url), "utf8")) as PropertyWorkspace;
const job = (o: Partial<CustomerJobView>): CustomerJobView => ({ id: "J", product: "Inspection + Report", priceInr: 14900, status: "REQUESTED", payment: "PENDING", requestedAt: "2026-12-01T10:00:00Z", scheduledAt: null, payOnline: false, ...o });
const prop = (o: Partial<CustomerPropertyView>): CustomerPropertyView => ({ id: "P1", title: "2 BHK Apartment", location: "Indore", type: "Apartment", createdAt: "2026-12-01T09:00:00Z", reportAvailable: false, jobs: [], ...o });

test("next action follows the latest booking", () => {
  assert.equal(nextAction(prop({})).kind, "BOOK");
  assert.equal(nextAction(prop({ jobs: [job({ payOnline: true })] })).kind, "PAY");
  assert.match(nextAction(prop({ jobs: [job({})] })).label, /confirm payment/);
  assert.equal(nextAction(prop({ jobs: [job({ status: "SCHEDULED", payment: "PAID" })] })).label, "Inspection scheduled");
  assert.equal(nextAction(prop({ reportAvailable: true, jobs: [job({ status: "DELIVERED", payment: "PAID" })] })).kind, "OPEN_REPORT");
  assert.equal(nextAction(prop({ jobs: [job({ status: "CANCELLED" })] })).label, "Book again");
  const older = job({ id: "OLD", status: "CANCELLED", requestedAt: "2026-11-01T00:00:00Z" });
  assert.equal(nextAction(prop({ jobs: [older, job({ status: "SCHEDULED", payment: "PAID" })] })).kind, "WAIT", "latest booking wins");
});

test("attention and groups use real data only; unknown document state is skipped", () => {
  const props = [prop({ id: "A", jobs: [job({ payOnline: true })] }), prop({ id: "B" }), prop({ id: "C", reportAvailable: true, jobs: [job({ status: "DELIVERED", payment: "PAID" })] })];
  const items = attentionItems(props, { C: [{ type: "Sale deed", why: "x" }] });
  assert.deepEqual(items.map((i) => `${i.propertyId}:${i.kind}`), ["A:PAY", "C:DOCUMENTS"]);
  const g = dashboardGroups(props);
  assert.deepEqual([g.inProgress.length, g.notBooked.length, g.reportsReady.length], [1, 1, 1]);
});

test("search covers properties and delivered reports; every word must match", () => {
  const index = searchIndex([prop({ id: sample.property.id, title: sample.property.title })], [sample]);
  assert.ok(index.some((e) => e.kind === "finding"));
  const f = sample.report.findings[0]!;
  const hits = searchEntries(index, f.title.split(" ")[0]!.toLowerCase());
  assert.ok(hits.some((h) => h.kind === "finding" && h.path === `report#${f.id}`));
  assert.deepEqual(searchEntries(index, ""), []);
  assert.deepEqual(searchEntries(index, "zzzz-no-match"), []);
  assert.ok(searchEntries(index, sample.property.id, ["property"]).every((h) => h.kind === "property"));
});

test("comparison says what is missing instead of treating it as zero", () => {
  const noPrice: PropertyWorkspace = {
    ...sample,
    property: { ...sample.property, id: "P-2" },
    records: { ...sample.records, costs: { ...sample.records.costs, ownership: [], negotiation: { ...sample.records.costs.negotiation, askingPrice: null } } },
    report: { ...sample.report, remediation: { min: 0, max: 0 }, systems: [] },
  };
  const rows = comparisonRows([sample, noPrice]);
  const row = (label: string) => rows.find((r) => r.label === label)!.values;
  assert.equal(row("Asking price")[1], "Not provided");
  assert.equal(row("Estimated remediation")[1], NOT_AVAILABLE);
  assert.equal(row("Five-year ownership cost")[1], NOT_AVAILABLE);
  assert.equal(row("Assessment coverage")[1], NOT_AVAILABLE);
  assert.ok(rows.every((r) => r.values.length === 2));
  assert.ok(compareProblem(1));
  assert.ok(compareProblem(5));
  assert.equal(compareProblem(3), null);
});
