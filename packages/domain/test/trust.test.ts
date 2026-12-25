import assert from "node:assert/strict";
import { test } from "node:test";
import { formatInr, formatInrRange } from "../src/trust.ts";

test("short amounts keep their size: a round number never loses its last zeros", () => {
  const cases: [number, string][] = [[500, "₹500"], [2000, "₹2k"], [9600, "₹10k"], [14900, "₹15k"], [19500, "₹20k"], [99600, "₹100k"], [250000, "₹2.5L"], [999600, "₹10L"], [1500000, "₹15L"], [12000000, "₹1.2Cr"], [10050000, "₹1Cr"]];
  for (const [n, shown] of cases) assert.equal(formatInr(n), shown);
  assert.equal(formatInrRange({ min: 9600, max: 19500 }), "₹10k–₹20k");
});
