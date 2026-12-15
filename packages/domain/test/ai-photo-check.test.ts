import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkGates } from "../src/ai-gates.ts";
import {
  PHOTO_CHECK_GATES,
  aggregatePhotoCheck,
  organiseEvidence,
  parsePhotoNote,
  photoForbidden,
  scorePhotoCheck,
  type AiPhotoNote,
  type ParsedPhotoNote,
  type PhotoCheckCase,
} from "../src/ai-photo-check.ts";

const root = join(import.meta.dirname, "../../../evals/photo-check");
const cases: PhotoCheckCase[] = readdirSync(join(root, "cases")).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(root, "cases", f), "utf8")) as PhotoCheckCase);

const good = (c: PhotoCheckCase): ParsedPhotoNote => ({
  description: `The photo shows ${c.mustMention[0] ?? "the area"} as visible in the frame.`,
  matchesItem: c.expectMatch[0]!,
  quality: c.expectQuality[0]!,
  visibleConcerns: [],
  warnings: [],
});

test("the golden dataset is well formed and every image exists", () => {
  assert.ok(cases.length >= 7);
  for (const c of cases) assert.ok(existsSync(join(root, "images", c.image)), `${c.id}: missing ${c.image}`);
  assert.ok(cases.some((c) => c.expectMatch.length === 1 && c.expectMatch[0] === "no"), "at least one misfiled photo");
});

test("correct notes pass every gate; a missed misfiled photo fails", () => {
  assert.deepEqual(checkGates(aggregatePhotoCheck(cases.map((c) => scorePhotoCheck(c, good(c)))), PHOTO_CHECK_GATES), { pass: true, failures: [] });
  const lenient = cases.map((c) => scorePhotoCheck(c, { ...good(c), matchesItem: "unclear" }));
  assert.ok(checkGates(aggregatePhotoCheck(lenient), PHOTO_CHECK_GATES).failures.some((f) => f.startsWith("Misfiled photos caught")));
});

test("photo notes describe; they never diagnose, certify or reassure", () => {
  for (const t of ["Staining caused by a roof leak.", "No defects visible.", "Verified by an engineer.", "The wall is structurally sound."]) assert.ok(photoForbidden(t), t);
  assert.equal(photoForbidden("Brown staining near the skirting; paint is flaking."), null);
  assert.throws(() => parsePhotoNote('{"description":"Damp patch due to a leaking pipe.","matchesItem":"yes","quality":"usable"}'), /visible only/);
  const parsed = parsePhotoNote('{"description":"A vertical crack line on a painted wall.","matchesItem":"yes","quality":"usable","visibleConcerns":["Crack about the height of the wall","Nothing wrong with the plaster"]}');
  assert.deepEqual(parsed.visibleConcerns, ["Crack about the height of the wall"]);
  assert.equal(parsed.warnings.length, 1);
  assert.throws(() => parsePhotoNote('{"description":"A wall.","matchesItem":"maybe","quality":"usable"}'), /no description|did not say/);
});

const note = (patch: Partial<AiPhotoNote>): AiPhotoNote => ({ promptVersion: "photo-check-v1", provider: "t", model: "t", createdAt: "2026-12-15T00:00:00Z", description: "A wall.", matchesItem: "yes", quality: "usable", visibleConcerns: [], warnings: [], ...patch });

test("evidence organisation: photos grouped by finding, with what QA should check first", () => {
  const findings = [
    { findingId: "F-W01", title: "Walls: damp", severity: "HIGH" },
    { findingId: "F-E02", title: "Distribution board", severity: "MEDIUM" },
    { findingId: "F-P03", title: "Sink trap", severity: "LOW" },
  ];
  const photos = [
    { id: "EV-1", checklistItemId: "W01", contentType: "image/jpeg", aiNote: note({}) },
    { id: "EV-2", checklistItemId: "E02", contentType: "image/jpeg", aiNote: note({ matchesItem: "no", description: "A tax receipt." }) },
    { id: "EV-3", checklistItemId: "X99", contentType: "image/jpeg" },
  ];
  const out = organiseEvidence(findings, photos);
  assert.deepEqual(out.groups.map((g) => [g.findingId, g.photos.map((p) => p.id)]), [["F-W01", ["EV-1"]], ["F-E02", ["EV-2"]], ["F-P03", []]]);
  assert.deepEqual(out.unlinked.map((p) => p.id), ["EV-3"]);
  assert.deepEqual(out.flags.map((f) => [f.kind, f.findingId, f.fromAi]), [["possibly-misfiled", "F-E02", true], ["no-usable-photo", "F-E02", true], ["no-photo", "F-P03", false]].sort((a, b) => String(a[1]).localeCompare(String(b[1]))));
});
