import type { AssessmentCoverage, Severity } from "./trust.ts";
import type { SystemName } from "./property.ts";

/** Inspector field workflow types (SSOT 34, 71, Phase 18). */

export type InspectionJob = {
  id: string;
  propertyId: string;
  propertyTitle: string;
  address: string;
  scheduledAt: string; // ISO 8601
  accessContact: string;
  customerNotes: string;
  checklistId: string;
  /** What QA asked for, while the inspection is back with the inspector. */
  returned?: ReturnedWork | null;
};

/** An inspection QA sent back: why, and the findings to correct. */
export type ReturnedWork = { at: string; reason: string; changes: { title: string; note: string }[] };

export type ChecklistItem = {
  id: string;
  category: Exclude<SystemName, "Documents">;
  label: string;
  guidance: string;
  /** Suggested measurement, e.g. moisture % or water pressure. */
  measurement?: { label: string; unit: string };
};

export type CapturedPhoto = {
  id: string;
  name: string;
  /** Small JPEG preview kept in the draft. The full-size file waits on the device until it is uploaded. */
  thumbnail: string;
  capturedAt: string;
  /** Set once the full-size file is stored and its SHA-256 checked by the server (evidence record id). */
  evidenceId?: string | null;
  /** A short video clip instead of a photo (absent for photos). */
  media?: { kind: "video"; contentType: "video/mp4" | "video/quicktime"; durationSeconds: number; sizeBytes: number };
};

export type ItemResult = {
  coverage: AssessmentCoverage | null;
  /** Required when coverage is NOT_ASSESSED, NOT_ACCESSIBLE or LIMITED. */
  coverageReason: string;
  /** Set when the inspector records an issue (a finding). */
  severity: Severity | null;
  observation: string;
  photos: CapturedPhoto[];
  measurement: string;
  /** Required when a finding has no photo. */
  noEvidenceReason: string;
};

export type RoomDimension = {
  id: string;
  room: string;
  lengthM: string;
  widthM: string;
  heightM: string;
};

export type InspectionDraft = {
  jobId: string;
  checkedInAt: string | null;
  results: Record<string, ItemResult>;
  rooms: RoomDimension[];
  submittedAt: string | null;
  updatedAt: string;
  /** What QA asked for, while the inspection is back with the inspector. */
  returned?: ReturnedWork | null;
  /** On the device only: the server's copy this one was made from (its `updatedAt`); null when the server had none. */
  basedOn?: string | null;
  /** On the device only: copies sent since then without an answer. One of them may have arrived. */
  attempts?: string[];
  /** On the device only: a photo went up since the last send. */
  unsent?: boolean;
};

export const emptyResult = (): ItemResult => ({
  coverage: null,
  coverageReason: "",
  severity: null,
  observation: "",
  photos: [],
  measurement: "",
  noEvidenceReason: "",
});
