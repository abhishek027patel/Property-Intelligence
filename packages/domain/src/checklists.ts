/**
 * Versioned inspection checklists and the Property Condition Taxonomy (SSOT 23, 140.4). A version is drafted,
 * submitted, approved by a second person (engineer review) and then published; published versions never change.
 * Jobs keep the version they were scheduled with, so a report always matches the checklist the inspector used.
 */
import type { ChecklistItem } from "./inspection.ts";
import type { Severity } from "./trust.ts";

export type TaxonomyEntry = {
  /** SSOT 23 fields for each defect category. */
  defectCategory: string;
  typicalSeverity: Severity;
  evidenceRequirement: string;
  recommendedAction: string;
  escalationCriteria: string;
  professionalReview: boolean;
  reinspection: boolean;
};

export type ChecklistVersionItem = ChecklistItem & { taxonomy: TaxonomyEntry | null };

export type ChecklistStatus = "DRAFT" | "IN_REVIEW" | "PUBLISHED" | "RETIRED";

export type ChecklistVersion = {
  id: string; // e.g. RES-V1
  family: string; // e.g. RES (residential)
  version: number;
  title: string;
  status: ChecklistStatus;
  items: ChecklistVersionItem[];
  author: string;
  submittedAt: string | null;
  approvedBy: string | null;
  publishedAt: string | null;
  changeNote: string;
};

export type ChecklistResult = { ok: true; value: ChecklistVersion } | { ok: false; reason: string };
const fail = (reason: string): ChecklistResult => ({ ok: false, reason });

export function itemsProblems(items: ChecklistVersionItem[]): string[] {
  const problems: string[] = [];
  if (items.length === 0) problems.push("Add at least one item.");
  const ids = new Set<string>();
  for (const i of items) {
    if (!/^[A-Z]{3}-\d{2}$/.test(i.id)) problems.push(`${i.id || "(no id)"}: use an id like STR-01.`);
    if (ids.has(i.id)) problems.push(`${i.id}: id used twice.`);
    ids.add(i.id);
    if (i.label.trim().length < 3) problems.push(`${i.id}: add a label.`);
    if (i.guidance.trim().length < 10) problems.push(`${i.id}: add guidance for the inspector.`);
    if (i.taxonomy && (i.taxonomy.evidenceRequirement.trim() === "" || i.taxonomy.recommendedAction.trim() === "")) problems.push(`${i.id}: taxonomy needs an evidence requirement and a recommended action.`);
  }
  return problems;
}

export function editDraft(v: ChecklistVersion, patch: { title?: string; items?: ChecklistVersionItem[]; changeNote?: string }): ChecklistResult {
  if (v.status !== "DRAFT") return fail("Only drafts can be edited. Start a new version to change a published checklist.");
  return { ok: true, value: { ...v, ...patch } };
}

export function submitForReview(v: ChecklistVersion, at: string): ChecklistResult {
  if (v.status !== "DRAFT") return fail("Only drafts can be submitted.");
  const problems = itemsProblems(v.items);
  if (problems.length) return fail(problems[0] ?? "Fix the items first.");
  if (v.changeNote.trim().length < 5) return fail("Describe what changed in this version.");
  return { ok: true, value: { ...v, status: "IN_REVIEW", submittedAt: at } };
}

export function returnToDraft(v: ChecklistVersion): ChecklistResult {
  if (v.status !== "IN_REVIEW") return fail("Only versions in review can be returned.");
  return { ok: true, value: { ...v, status: "DRAFT", submittedAt: null } };
}

/** Approval publishes the version and retires the family's previous published version. Author cannot approve their own. */
export function approveAndPublish(v: ChecklistVersion, approver: string, at: string, all: ChecklistVersion[]): { ok: true; value: ChecklistVersion; retired: ChecklistVersion[] } | { ok: false; reason: string } {
  if (v.status !== "IN_REVIEW") return { ok: false, reason: "Only versions in review can be approved." };
  if (approver === v.author) return { ok: false, reason: "A second person must approve (the author cannot approve their own version)." };
  const retired = all.filter((x) => x.family === v.family && x.status === "PUBLISHED").map((x) => ({ ...x, status: "RETIRED" as const }));
  return { ok: true, value: { ...v, status: "PUBLISHED", approvedBy: approver, publishedAt: at }, retired };
}

export function newDraftFrom(base: ChecklistVersion, author: string, all: ChecklistVersion[]): ChecklistVersion {
  const next = Math.max(...all.filter((x) => x.family === base.family).map((x) => x.version)) + 1;
  return { ...base, id: `${base.family}-V${next}`, version: next, status: "DRAFT", author, submittedAt: null, approvedBy: null, publishedAt: null, changeNote: "" };
}

export function publishedVersion(all: ChecklistVersion[], family: string): ChecklistVersion | null {
  return all.find((x) => x.family === family && x.status === "PUBLISHED") ?? null;
}
