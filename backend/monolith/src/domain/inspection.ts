// Ported from frontend/figma/lib/domain/inspection.ts — keep in sync until both move to packages/domain.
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
};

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
  /** Small JPEG thumbnail kept on the device. Full-size upload needs the evidence service. */
  thumbnail: string;
  capturedAt: string;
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
