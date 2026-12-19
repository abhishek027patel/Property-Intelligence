import { test } from "node:test";
import assert from "node:assert/strict";
import { samplePropertyWorkspace } from "@pi/domain/sample";
import { bySeverity, hasReport, severityCounts } from "../lib/report-core.ts";

test("findings are listed most serious first, with counts per severity", () => {
  const f = samplePropertyWorkspace.report.findings;
  const sorted = bySeverity(f);
  const order = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
  for (let i = 1; i < sorted.length; i++) assert.ok(order.indexOf(sorted[i - 1]?.severity ?? "") <= order.indexOf(sorted[i]?.severity ?? ""));
  assert.match(severityCounts(f), /^\d+ (critical|high|medium|low)(, \d+ (critical|high|medium|low))*$/);
  assert.equal(severityCounts([]), "");
  assert.equal(hasReport(samplePropertyWorkspace), true);
});
