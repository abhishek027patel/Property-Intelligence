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

test("form helpers: Indian date, rupees and capped toggles", async () => {
  const { parseRupees, todayInIndia, toggleId } = await import("../lib/entry-core.ts");
  assert.equal(todayInIndia(Date.parse("2026-12-20T19:00:00Z")), "2026-12-21");
  assert.equal(todayInIndia(Date.parse("2026-12-20T18:00:00Z")), "2026-12-20");
  assert.equal(parseRupees(""), null);
  assert.equal(parseRupees("₹1,25,000"), 125000);
  assert.ok(Number.isNaN(parseRupees("12k") ?? 0));
  assert.deepEqual(toggleId(["a"], "b", 2), ["a", "b"]);
  assert.deepEqual(toggleId(["a", "b"], "c", 2), ["a", "b"]);
  assert.deepEqual(toggleId(["a", "b"], "a", 2), ["b"]);
});

test("an owner entry with an unparseable amount is refused by the shared rules", async () => {
  const { ownerEntryProblems } = await import("@pi/domain/passport-entries");
  const { parseRupees } = await import("../lib/entry-core.ts");
  const input = { date: "2026-12-01", kind: "Repair" as const, title: "Fixed the leak", provider: null, actualCost: parseRupees("12k"), warranty: null, documentIds: [] };
  assert.ok(ownerEntryProblems(input, "2026-12-20", []).length > 0);
  assert.deepEqual(ownerEntryProblems({ ...input, actualCost: parseRupees("12,000") }, "2026-12-20", []), []);
});

test("website links open the same place in the app; shared links stay in the browser", async () => {
  const { appPathFor, hostOf } = await import("../lib/links-core.ts");
  assert.equal(appPathFor("/properties/PI-PUN-2026-000123/report"), "/properties/PI-PUN-2026-000123");
  assert.equal(appPathFor("/property/PI-PUN-2026-000123/costs"), "/properties/PI-PUN-2026-000123/decision");
  assert.equal(appPathFor("/properties/PI-PUN-2026-000123/passport/"), "/properties/PI-PUN-2026-000123/passport");
  assert.equal(appPathFor("/properties/PI-PUN-2026-000123/report/F-001"), "/properties/PI-PUN-2026-000123/findings/F-001");
  assert.equal(appPathFor("/properties/PI-PUN-2026-000123/unknown-section"), "/properties/PI-PUN-2026-000123");
  assert.equal(appPathFor("/account"), "/");
  assert.equal(appPathFor("/shared/passport/abc"), null);
  assert.equal(appPathFor("/properties/../../etc"), "/");
  assert.equal(appPathFor("/help/C-1"), "/help/C-1");
  assert.equal(appPathFor("/anything?x=1#y"), "/");
  assert.equal(hostOf("https://pi.example.in/"), "pi.example.in");
  assert.equal(hostOf("http://localhost:3000"), null);
  assert.equal(hostOf(""), null);
});

test("the app-link paths in app.config.ts match the app's own list", async () => {
  const links = await import("../lib/links-core.ts");
  const cfg = await import("../app.config.ts");
  assert.deepEqual([...cfg.APP_LINK_PATH_PREFIXES], [...links.APP_LINK_PATH_PREFIXES]);
  process.env.EXPO_PUBLIC_WEBSITE_URL = "https://pi.example.in";
  const out = cfg.default({ config: { name: "x", slug: "x" } } as never) as { android?: { intentFilters?: { data?: { host?: string; pathPrefix?: string }[] }[] }; ios?: { associatedDomains?: string[] } };
  assert.equal(out.ios?.associatedDomains?.[0], "applinks:pi.example.in");
  assert.deepEqual(out.android?.intentFilters?.[0]?.data?.map((d) => d.pathPrefix), [...links.APP_LINK_PATH_PREFIXES]);
  process.env.EXPO_PUBLIC_WEBSITE_URL = "http://localhost:3000";
  assert.equal((cfg.default({ config: { name: "x", slug: "x" } } as never) as { ios?: unknown }).ios, undefined, "no app links without https");
});
