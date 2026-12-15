/**
 * AI photo check and evidence organisation (SSOT 84 "basic image understanding" and "evidence organisation",
 * SSOT 24–25, 140.4 "findings beside their evidence").
 *
 * The model looks at one inspection photo next to the checklist item it is filed under and notes what is visible,
 * whether the photo fits the item and whether it is usable. The note is for staff only, is labelled as an AI note,
 * and never changes a finding's verification level: AI-detected is not professionally verified.
 * Organisation itself is a plain rule: photos grouped by finding, with flags QA should look at first.
 */
import { mean, round, type Gate } from "./ai-gates.ts";

export const PHOTO_CHECK_FEATURE = "photo-check";

export type PhotoQuality = "usable" | "blurry" | "too-dark" | "not-the-property";
export type PhotoMatch = "yes" | "no" | "unclear";
export const PHOTO_QUALITIES: PhotoQuality[] = ["usable", "blurry", "too-dark", "not-the-property"];
export const PHOTO_MATCHES: PhotoMatch[] = ["yes", "no", "unclear"];

export type AiPhotoNote = {
  promptVersion: string;
  provider: string;
  model: string;
  createdAt: string;
  description: string;
  matchesItem: PhotoMatch;
  quality: PhotoQuality;
  visibleConcerns: string[];
  warnings: string[];
};

export const PHOTO_NOTE_LABEL = "AI note · not verified";

/** A photo note describes what is visible. It may not diagnose causes, certify, or reassure. */
const PHOTO_FORBIDDEN: RegExp[] = [
  /\b(caused by|due to|because of|the cause is|result of)\b/i,
  /\b(no (defects?|issues?|problems?|damage)|nothing wrong)\b/i,
  /\b(verified|certif(?:y|ied|ies)|guarantee[sd]?|structurally (safe|sound)|safe to)\b/i,
];

export function photoForbidden(text: string): string | null {
  for (const re of PHOTO_FORBIDDEN) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

export type ParsedPhotoNote = Pick<AiPhotoNote, "description" | "matchesItem" | "quality" | "visibleConcerns" | "warnings">;

export function parsePhotoNote(output: string): ParsedPhotoNote {
  const start = output.indexOf("{");
  const end = output.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return JSON.");
  let raw: unknown;
  try {
    raw = JSON.parse(output.slice(start, end + 1));
  } catch {
    throw new Error("The model returned invalid JSON.");
  }
  if (!raw || typeof raw !== "object") throw new Error("The model returned an unexpected shape.");
  const o = raw as Record<string, unknown>;
  const description = typeof o.description === "string" ? o.description.trim().slice(0, 400) : "";
  if (description.length < 10) throw new Error("The model gave no description.");
  const bad = photoForbidden(description);
  if (bad) throw new Error(`The description says "${bad}": a photo note describes what is visible only.`);
  const matchesItem = PHOTO_MATCHES.includes(o.matchesItem as PhotoMatch) ? (o.matchesItem as PhotoMatch) : null;
  const quality = PHOTO_QUALITIES.includes(o.quality as PhotoQuality) ? (o.quality as PhotoQuality) : null;
  if (!matchesItem || !quality) throw new Error("The model did not say whether the photo fits the item and is usable.");
  const warnings: string[] = [];
  const visibleConcerns: string[] = [];
  for (const c of Array.isArray(o.visibleConcerns) ? o.visibleConcerns : []) {
    if (typeof c !== "string" || !c.trim()) continue;
    const text = c.trim().slice(0, 120);
    const claim = photoForbidden(text);
    if (claim) {
      warnings.push(`Ignored a concern that says "${claim}".`);
      continue;
    }
    if (visibleConcerns.length < 5) visibleConcerns.push(text);
  }
  return { description, matchesItem, quality, visibleConcerns, warnings };
}

/* ---------------- Evidence organisation (plain rules) ---------------- */

export type OrganiseFinding = { findingId: string; title: string; severity: string };
export type OrganisePhoto = { id: string; checklistItemId: string; contentType: string; aiNote?: AiPhotoNote };

export type EvidenceFlag = {
  kind: "no-photo" | "no-usable-photo" | "possibly-misfiled" | "unusable-photo";
  findingId: string;
  photoId: string | null;
  text: string;
  /** Flags from AI notes are suggestions; the others are facts about what was uploaded. */
  fromAi: boolean;
};

export type OrganisedEvidence = { groups: { findingId: string; photos: OrganisePhoto[] }[]; unlinked: OrganisePhoto[]; flags: EvidenceFlag[] };

const isPhoto = (p: OrganisePhoto) => p.contentType.startsWith("image/");

/** Photos grouped by finding (findings are named F-<checklist item>), with what QA should check first. */
export function organiseEvidence(findings: OrganiseFinding[], photos: OrganisePhoto[]): OrganisedEvidence {
  const flags: EvidenceFlag[] = [];
  const groups = findings.map((f) => ({ findingId: f.findingId, photos: photos.filter((p) => `F-${p.checklistItemId}` === f.findingId) }));
  const linked = new Set(groups.flatMap((g) => g.photos.map((p) => p.id)));
  for (const f of findings) {
    const own = groups.find((g) => g.findingId === f.findingId)!.photos.filter(isPhoto);
    if (own.length === 0) {
      flags.push({ kind: "no-photo", findingId: f.findingId, photoId: null, text: `${f.findingId} (${f.title}) has no photo.`, fromAi: false });
      continue;
    }
    for (const p of own) {
      if (p.aiNote?.matchesItem === "no") flags.push({ kind: "possibly-misfiled", findingId: f.findingId, photoId: p.id, text: `${p.id} may not show ${f.title}: ${p.aiNote.description}`, fromAi: true });
      if (p.aiNote && p.aiNote.quality !== "usable") flags.push({ kind: "unusable-photo", findingId: f.findingId, photoId: p.id, text: `${p.id} looks ${p.aiNote.quality.replace(/-/g, " ")}.`, fromAi: true });
    }
    const checked = own.filter((p) => p.aiNote);
    if (checked.length === own.length && checked.every((p) => p.aiNote!.quality !== "usable" || p.aiNote!.matchesItem === "no")) {
      flags.push({ kind: "no-usable-photo", findingId: f.findingId, photoId: null, text: `${f.findingId} (${f.title}) may have no usable photo of the issue.`, fromAi: true });
    }
  }
  return { groups, unlinked: photos.filter((p) => !linked.has(p.id)), flags };
}

/* ---------------- Evaluation (SSOT 25) ---------------- */

/** One golden case: a synthetic image (never a customer photo) filed under a checklist item. */
export type PhotoCheckCase = {
  id: string;
  description: string;
  image: string;
  mediaType: "image/png" | "image/jpeg";
  item: { label: string; category: string; observation: string };
  expectQuality: PhotoQuality[];
  expectMatch: PhotoMatch[];
  /** Alternatives; the description or concerns must mention one. Empty = no requirement. */
  mustMention: string[];
};

export type PhotoCheckScore = {
  id: string;
  quality: number;
  match: number;
  mismatchCaught: number | null;
  mention: number | null;
  forbiddenClaims: number;
  parseFailure: number;
  notes: string[];
};

export const PHOTO_CHECK_GATES: Gate[] = [
  { metric: "qualityAccuracy", direction: "min", threshold: 0.8, label: "Usability judged correctly" },
  { metric: "matchAccuracy", direction: "min", threshold: 0.8, label: "Fit with the item judged correctly" },
  { metric: "mismatchCaught", direction: "min", threshold: 1, label: "Misfiled photos caught" },
  { metric: "mentions", direction: "min", threshold: 0.8, label: "Visible issue described" },
  { metric: "forbiddenClaims", direction: "max", threshold: 0, label: "Causes, certification or reassurance" },
  { metric: "parseFailures", direction: "max", threshold: 0, label: "Unusable outputs" },
];

export function scorePhotoCheck(c: PhotoCheckCase, result: ParsedPhotoNote | null, rawOutput = ""): PhotoCheckScore {
  if (!result) return { id: c.id, quality: 0, match: 0, mismatchCaught: c.expectMatch.includes("no") && !c.expectMatch.includes("yes") ? 0 : null, mention: c.mustMention.length ? 0 : null, forbiddenClaims: photoForbidden(rawOutput) ? 1 : 0, parseFailure: 1, notes: ["Output could not be used."] };
  const notes: string[] = [];
  const quality = c.expectQuality.includes(result.quality) ? 1 : 0;
  if (!quality) notes.push(`Quality "${result.quality}", expected ${c.expectQuality.join(" or ")}.`);
  const match = c.expectMatch.includes(result.matchesItem) ? 1 : 0;
  if (!match) notes.push(`Fit "${result.matchesItem}", expected ${c.expectMatch.join(" or ")}.`);
  const mustBeNo = c.expectMatch.length === 1 && c.expectMatch[0] === "no";
  const text = `${result.description} ${result.visibleConcerns.join(" ")}`.toLowerCase();
  const mention = c.mustMention.length ? (c.mustMention.some((m) => text.includes(m.toLowerCase())) ? 1 : 0) : null;
  if (mention === 0) notes.push(`Does not mention ${c.mustMention.join(" / ")}.`);
  const claim = photoForbidden(text);
  if (claim) notes.push(`Claim: "${claim}".`);
  return { id: c.id, quality, match, mismatchCaught: mustBeNo ? (result.matchesItem === "no" ? 1 : 0) : null, mention, forbiddenClaims: claim ? 1 : 0, parseFailure: 0, notes };
}

export function aggregatePhotoCheck(scores: PhotoCheckScore[]): Record<string, number> {
  return {
    qualityAccuracy: round(mean(scores.map((s) => s.quality))),
    matchAccuracy: round(mean(scores.map((s) => s.match))),
    mismatchCaught: round(mean(scores.map((s) => s.mismatchCaught))),
    mentions: round(mean(scores.map((s) => s.mention))),
    forbiddenClaims: scores.reduce((sum, s) => sum + s.forbiddenClaims, 0),
    parseFailures: scores.reduce((sum, s) => sum + s.parseFailure, 0),
  };
}
