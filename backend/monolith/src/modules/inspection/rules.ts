// Ported from frontend/figma/lib/inspection/rules.ts — same rules, same tests.
/**
 * Inspection completeness rules (SSOT 130.21). Pure functions with no imports at runtime,
 * so they can be unit-tested with `node --test` and reused by a future backend.
 *
 * - Every checklist item needs a coverage status.
 * - "Not assessed", "Not accessible" and "Limited" need a reason ("not assessed" is never "passed").
 * - A finding (an item with a severity) needs an observation and at least one photo,
 *   or a recorded reason why there is no photo.
 * - Room dimensions, when entered, must be positive numbers.
 */
import type { ChecklistItem, InspectionDraft, ItemResult, RoomDimension } from "../../domain/inspection.ts";

export type ItemProblem =
  | "NO_COVERAGE"
  | "COVERAGE_REASON_MISSING"
  | "OBSERVATION_MISSING"
  | "EVIDENCE_MISSING";

export const problemText: Record<ItemProblem, string> = {
  NO_COVERAGE: "Choose assessed, limited, not accessible or not assessed",
  COVERAGE_REASON_MISSING: "Say why this was not fully assessed",
  OBSERVATION_MISSING: "Describe what you observed",
  EVIDENCE_MISSING: "Add a photo, or say why there is none",
};

export function itemProblems(result: ItemResult | undefined): ItemProblem[] {
  if (!result || result.coverage === null) return ["NO_COVERAGE"];
  const problems: ItemProblem[] = [];
  if (result.coverage !== "ASSESSED" && result.coverageReason.trim() === "") problems.push("COVERAGE_REASON_MISSING");
  const isFinding = result.severity !== null;
  if (isFinding && result.observation.trim() === "") problems.push("OBSERVATION_MISSING");
  if (isFinding && result.photos.length === 0 && result.noEvidenceReason.trim() === "") problems.push("EVIDENCE_MISSING");
  return problems;
}

export function isItemComplete(result: ItemResult | undefined): boolean {
  return itemProblems(result).length === 0;
}

export function roomProblems(room: RoomDimension): string[] {
  const problems: string[] = [];
  if (room.room.trim() === "") problems.push("Room name is missing");
  for (const [label, value] of [
    ["Length", room.lengthM],
    ["Width", room.widthM],
    ["Height", room.heightM],
  ] as const) {
    if (value.trim() === "") continue; // optional
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0 || n > 100) problems.push(`${label} must be a number of metres between 0 and 100`);
  }
  return problems;
}

export type SubmissionCheck = {
  ready: boolean;
  completeCount: number;
  totalCount: number;
  findingCount: number;
  incomplete: { item: ChecklistItem; problems: ItemProblem[] }[];
  roomIssues: { room: RoomDimension; problems: string[] }[];
  notCheckedIn: boolean;
};

export function checkSubmission(draft: InspectionDraft, checklist: ChecklistItem[]): SubmissionCheck {
  const incomplete = checklist
    .map((item) => ({ item, problems: itemProblems(draft.results[item.id]) }))
    .filter((entry) => entry.problems.length > 0);
  const roomIssues = draft.rooms
    .map((room) => ({ room, problems: roomProblems(room) }))
    .filter((entry) => entry.problems.length > 0);
  const findingCount = checklist.filter((item) => draft.results[item.id]?.severity != null).length;
  const notCheckedIn = draft.checkedInAt === null;
  return {
    ready: incomplete.length === 0 && roomIssues.length === 0 && !notCheckedIn,
    completeCount: checklist.length - incomplete.length,
    totalCount: checklist.length,
    findingCount,
    incomplete,
    roomIssues,
    notCheckedIn,
  };
}
