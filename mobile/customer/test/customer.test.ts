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

import { nextDates } from "../lib/booking-core.ts";

test("visit dates start tomorrow in India, whatever the phone's time zone", () => {
  // 20 Dec 2026 23:30 IST is still 20 Dec in IST (18:00 UTC).
  assert.deepEqual(nextDates(2, Date.UTC(2026, 11, 20, 18, 0)), ["2026-12-21", "2026-12-22"]);
  // 21 Dec 00:30 IST (19:00 UTC on the 20th) is already the 21st in India.
  assert.equal(nextDates(1, Date.UTC(2026, 11, 20, 19, 0))[0], "2026-12-22");
});
