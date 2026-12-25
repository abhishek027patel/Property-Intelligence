import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { reportDocument } from "../src/domain/report-document.ts";
import type { PropertyWorkspace } from "../src/domain/property.ts";
import { encodeText, renderReportPdf, textWidth, wrap } from "../src/platform/pdf.ts";

const ws = JSON.parse(readFileSync(join(import.meta.dirname, "../src/fixtures/sample-workspace.json"), "utf8")) as PropertyWorkspace;
const pdf = renderReportPdf(reportDocument(ws, "2026-12-15T10:00:00Z"));
const raw = pdf.toString("latin1");

test("the PDF is well formed: header, object offsets in the cross-reference table, trailer", () => {
  assert.ok(raw.startsWith("%PDF-1.4"));
  assert.ok(raw.trimEnd().endsWith("%%EOF"));
  const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(raw)?.[1]);
  assert.ok(raw.slice(startxref).startsWith("xref"));
  const entries = [...raw.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.ok(entries.length > 6);
  entries.forEach((offset, i) => assert.ok(raw.slice(offset).startsWith(`${i + 1} 0 obj`), `object ${i + 1} at ${offset}`));
  for (const m of raw.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = m.index! + m[0].length;
    assert.equal(raw.slice(start + Number(m[1]), start + Number(m[1]) + 10), "\nendstream", "stream lengths are exact");
  }
});

test("every page has a numbered footer; the content is there as text", () => {
  const pages = Number(/\/Count (\d+)/.exec(raw)?.[1]);
  assert.ok(pages >= 2);
  for (let i = 1; i <= pages; i++) assert.ok(raw.includes(`Page ${i} of ${pages})`), `page ${i}`);
  assert.ok(raw.includes("(Assessment coverage)"));
  assert.ok(raw.includes("SAMPLE DATA"));
});

test("text encoding: the rupee sign is spelt out, typographic marks map to Windows-1252, the rest becomes ?", () => {
  assert.deepEqual(encodeText("₹18k–₹34k"), [..."INR 18k"].map((c) => c.charCodeAt(0)).concat([0x96], [..."INR 34k"].map((c) => c.charCodeAt(0))));
  assert.deepEqual(encodeText("·•"), [0xb7, 0x95]);
  assert.deepEqual(encodeText("घर"), [63, 63]);
});

test("wrapping keeps lines within the width", () => {
  const long = "Confirm the moisture source, validate electrical distribution and obtain the completion certificate before you commit.";
  for (const line of wrap(long, "F1", 10, 200)) assert.ok(textWidth(line, "F1", 10) <= 200, line);
  assert.deepEqual(wrap("one two", "F1", 10, 1000), ["one two"]);
});

test("the PDFs are the ones the Java service has to make (make-report-document.mjs)", () => {
  const cases = JSON.parse(readFileSync(join(import.meta.dirname, "../../../packages/domain/test/vectors/report-document.json"), "utf8")) as { name: string; workspace: PropertyWorkspace; generatedAt: string; pdfSha256: string }[];
  for (const c of cases) assert.equal(createHash("sha256").update(renderReportPdf(reportDocument(c.workspace, c.generatedAt))).digest("hex"), c.pdfSha256, c.name);
});
