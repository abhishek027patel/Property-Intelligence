import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { PropertyWorkspace } from "../src/property.ts";
import { REPORT_LIMITS, reportDocument, type DocBlock } from "../src/report-document.ts";
import { samplePropertyWorkspace } from "../src/sample/sample-property.ts";

const doc = reportDocument(samplePropertyWorkspace, "2026-12-15T10:00:00Z");
const text = JSON.stringify(doc.blocks);
const findings = doc.blocks.filter((b): b is Extract<DocBlock, { kind: "finding" }> => b.kind === "finding");

test("a sample report says so first, and in every page footer", () => {
  assert.deepEqual(doc.blocks[0], { kind: "notice", text: "SAMPLE DATA. This is an illustrative report for a sample property, not a real inspection." });
  assert.match(doc.footer, /SAMPLE DATA/);
  const real = reportDocument({ ...samplePropertyWorkspace, isSample: false }, "2026-12-15T10:00:00Z");
  assert.notEqual(real.blocks[0]?.kind, "notice");
  assert.doesNotMatch(real.footer, /SAMPLE/);
});

test("trust stays three dimensions: coverage per system, verification and issue status per finding", () => {
  assert.ok(text.includes("Assessment coverage"));
  for (const f of findings) {
    const labels = f.rows.map(([label]) => label);
    assert.ok(labels.includes("Verification") && labels.includes("Issue status") && labels.includes("Confidence"), f.title);
  }
  assert.doesNotMatch(text, /health score|\d+\s*\/\s*100|\d+%\s*confiden/i);
});

test("estimates are ranges and never called quotes; limits are always printed", () => {
  for (const f of findings) {
    const estimate = f.rows.find(([label]) => label === "Estimate")?.[1] ?? "";
    assert.ok(/–.*not a quote|Needs a vendor quote/.test(estimate), estimate);
  }
  assert.ok(doc.blocks.some((b) => b.kind === "paragraph" && b.text === REPORT_LIMITS));
  assert.match(REPORT_LIMITS, /Not assessed is not passed/);
  assert.match(REPORT_LIMITS, /not a legal title guarantee/);
});

test("an AI synthesis is labelled as not professionally verified", () => {
  const i = doc.blocks.findIndex((b) => b.kind === "heading" && b.text === "AI synthesis");
  assert.ok(i > 0);
  assert.deepEqual(doc.blocks[i + 1], { kind: "paragraph", text: "AI-generated and not professionally verified.", muted: true });
  const none = reportDocument({ ...samplePropertyWorkspace, report: { ...samplePropertyWorkspace.report, aiSynthesis: null } }, "2026-12-15T10:00:00Z");
  assert.ok(!none.blocks.some((b) => b.kind === "heading" && b.text === "AI synthesis"));
});

test("the cases that the Java service follows are up to date (make-report-document.mjs)", () => {
  const cases = JSON.parse(readFileSync(new URL("./vectors/report-document.json", import.meta.url), "utf8")) as { workspace: PropertyWorkspace; generatedAt: string; document: unknown }[];
  for (const c of cases) assert.deepEqual(JSON.parse(JSON.stringify(reportDocument(c.workspace, c.generatedAt))), c.document);
});

test("the file name is safe", () => {
  assert.equal(doc.fileName, "Property-Health-Report-PI-IND-2026-000184.pdf");
});
