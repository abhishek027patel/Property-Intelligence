import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { approveAndPublish, itemsProblems, newDraftFrom, returnToDraft, submitForReview, type ChecklistVersion, type ChecklistVersionItem } from "../src/checklists.ts";
import { schedulingProblems, workload, type InspectorProfile } from "../src/inspectors.ts";
import type { OpsJob } from "../src/operations.ts";

/**
 * Shared rule cases (test/vectors/*.json). The Java services run the same files, so a rule cannot change in one place only.
 */
const load = (name: string) => JSON.parse(readFileSync(new URL(`./vectors/${name}.json`, import.meta.url), "utf8"));

const full = (j: Record<string, unknown>): OpsJob =>
  ({ propertyId: "P", propertyTitle: "Flat", customerName: "C", product: "Inspection + Report", priceInr: 14900, payment: "PAID",
    requestedAt: "2026-01-10T10:00:00+05:30", customerNotes: "", internalNotes: "", audit: [], ...j }) as unknown as OpsJob;

const inspectors = load("inspectors") as {
  schedulingProblems: { name: string; inspector: InspectorProfile; job: Pick<OpsJob, "id" | "city">; scheduledAt: string; jobs: Record<string, unknown>[]; expected: string[] }[];
  workload: { name: string; inspectorId: string; jobs: Record<string, unknown>[]; expected: unknown }[];
};

for (const c of inspectors.schedulingProblems) {
  test(`schedulingProblems: ${c.name}`, () => {
    assert.deepEqual(schedulingProblems(c.inspector, c.job, c.scheduledAt, c.jobs.map(full)), c.expected);
  });
}

for (const c of inspectors.workload) {
  test(`workload: ${c.name}`, () => {
    assert.deepEqual(workload(c.inspectorId, c.jobs.map(full)), c.expected);
  });
}

const checklists = load("checklists") as {
  itemsProblems: { name: string; items: ChecklistVersionItem[]; expected: string[] }[];
  submitForReview: { name: string; version: ChecklistVersion; at: string; expected: unknown }[];
  returnToDraft: { name: string; version: ChecklistVersion; expected: unknown }[];
  approveAndPublish: { name: string; version: ChecklistVersion; approver: string; at: string; all: ChecklistVersion[]; expected: unknown }[];
  newDraftFrom: { name: string; base: ChecklistVersion; author: string; all: ChecklistVersion[]; expected: ChecklistVersion }[];
};

for (const c of checklists.itemsProblems) test(`itemsProblems: ${c.name}`, () => assert.deepEqual(itemsProblems(c.items), c.expected));
for (const c of checklists.submitForReview) test(`submitForReview: ${c.name}`, () => assert.deepEqual(submitForReview(c.version, c.at), c.expected));
for (const c of checklists.returnToDraft) test(`returnToDraft: ${c.name}`, () => assert.deepEqual(returnToDraft(c.version), c.expected));
for (const c of checklists.approveAndPublish) {
  test(`approveAndPublish: ${c.name}`, () => assert.deepEqual(approveAndPublish(c.version, c.approver, c.at, c.all), c.expected));
}
for (const c of checklists.newDraftFrom) test(`newDraftFrom: ${c.name}`, () => assert.deepEqual(newDraftFrom(c.base, c.author, c.all), c.expected));
