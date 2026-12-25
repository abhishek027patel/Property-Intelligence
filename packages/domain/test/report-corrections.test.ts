import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ReportDraft } from "../src/report.ts";
import { correctedReportProblems, reportCorrectionDecisionProblem, reportCorrectionProblems, type ReportCorrection, type ReportCorrectionInput } from "../src/report-corrections.ts";

/** Shared with inspection-service (Java): written by vectors/make-report-corrections.mjs. */
const shared = JSON.parse(readFileSync(new URL("./vectors/report-corrections.json", import.meta.url), "utf8")) as {
  problems: { name: string; input: ReportCorrectionInput; waiting: number; expected: string[] }[];
  decision: { name: string; status: ReportCorrection["status"]; decision: "ACCEPTED" | "REJECTED"; note: string; expected: string | null }[];
  publish: { name: string; version: number; note: string; expected: string[] }[];
};
const at = (version: number) => ({ version }) as ReportDraft;
for (const c of shared.problems) test(`reporting a mistake: ${c.name}`, () => assert.deepEqual(reportCorrectionProblems(c.input, [{ id: "F-1", title: "Crack" }], c.waiting), c.expected));
for (const c of shared.decision) test(`deciding: ${c.name}`, () => assert.equal(reportCorrectionDecisionProblem({ status: c.status } as ReportCorrection, c.decision, c.note), c.expected));
for (const c of shared.publish) test(`publishing: ${c.name}`, () => assert.deepEqual(correctedReportProblems(at(1), at(c.version), c.note), c.expected));
