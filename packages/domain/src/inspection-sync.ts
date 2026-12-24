/**
 * Inspection drafts between a device and the API (SSOT 71, 141.3), shared by the web inspector app and the mobile
 * app. The API stores photos as evidence ids (files already uploaded and checked); previews stay on the device.
 */
import { emptyResult, type CapturedPhoto, type InspectionDraft, type ItemResult, type ReturnedWork } from "./inspection.ts";
import type { Severity } from "./trust.ts";

export type ApiItemResult = Omit<ItemResult, "photos"> & { photoEvidenceIds: string[] };

/** The draft as `PUT /v1/inspector/jobs/{jobId}/draft` takes it and `GET …/draft` returns it. */
export type ApiDraft = {
  jobId: string;
  checkedInAt: string | null;
  results: Record<string, ApiItemResult>;
  rooms: InspectionDraft["rooms"];
  submittedAt: string | null;
  updatedAt: string;
  /** From the server only: what QA asked for when it sent the inspection back. */
  returned?: ReturnedWork | null;
};

/** Only photos already uploaded go up; the others wait on the device. */
export function toApiDraft(draft: InspectionDraft): ApiDraft {
  const results = Object.fromEntries(
    Object.entries(draft.results).map(([id, r]) => {
      const { photos, ...rest } = r;
      return [id, { ...rest, photoEvidenceIds: photos.flatMap((p) => (p.evidenceId ? [p.evidenceId] : [])) }];
    }),
  );
  return { jobId: draft.jobId, checkedInAt: draft.checkedInAt, results, rooms: draft.rooms, submittedAt: null, updatedAt: draft.updatedAt };
}

/** The server's copy (after a conflict, or on a new device). Photos come back as stored evidence without previews. */
export function fromApiDraft(data: ApiDraft): InspectionDraft {
  const results = Object.fromEntries(
    Object.entries(data.results).map(([id, r]) => {
      const { photoEvidenceIds, ...rest } = r;
      const photos: CapturedPhoto[] = photoEvidenceIds.map((evidenceId) => ({ id: evidenceId, name: evidenceId, thumbnail: "", capturedAt: "", evidenceId }));
      return [id, { ...rest, photos }];
    }),
  );
  return { ...data, results };
}

/** Every photo in the draft that is waiting for upload, with the item it belongs to. */
export function pendingPhotos(d: InspectionDraft): { itemId: string; photo: CapturedPhoto }[] {
  return Object.entries(d.results).flatMap(([itemId, r]) => r.photos.filter((p) => !p.evidenceId).map((photo) => ({ itemId, photo })));
}

/**
 * "Use the server copy" after a conflict: the server's answers win, but photos still waiting on this device are kept
 * (the server cannot have them yet), each on its own item.
 */
export function takeServerCopy(local: InspectionDraft, server: InspectionDraft): InspectionDraft {
  const results = { ...server.results };
  for (const { itemId, photo } of pendingPhotos(local)) {
    const r = results[itemId] ?? emptyResult();
    results[itemId] = { ...r, photos: [...r.photos, photo] };
  }
  return { ...server, results };
}

/**
 * QA can send a submitted inspection back. The server then answers with an open draft; this device's locked copy opens
 * again too (kept as it is, with its photo previews, unless another device has saved a newer one meanwhile).
 */
export function reopenIfReturned(local: InspectionDraft, server: InspectionDraft | null): InspectionDraft {
  if (!local.submittedAt || !server || server.submittedAt) return local;
  const base = Date.parse(server.updatedAt) > Date.parse(local.updatedAt) ? takeServerCopy(local, server) : local;
  return { ...base, submittedAt: null, returned: server.returned ?? null };
}

/** Photos taken but not yet uploaded. */
export function waitingPhotos(draft: InspectionDraft): number {
  return Object.values(draft.results).reduce((n, r) => n + r.photos.filter((p) => !p.evidenceId).length, 0);
}

export function newDraft(jobId: string, now: string): InspectionDraft {
  return { jobId, checkedInAt: null, results: {}, rooms: [], submittedAt: null, updatedAt: now };
}

export const severityLabel: Record<Severity, string> = { CRITICAL: "Critical", HIGH: "High", MEDIUM: "Medium", LOW: "Low" };

/** What an inspector reads when the server refused files: which ones, why, and what to do. */
export const refusedMessage = (files: string[]) =>
  `${files.length === 1 ? "One file was" : `${files.length} files were`} not accepted. Everything else is saved. ${files.slice(0, 3).join(" ")}${files.length > 3 ? ` And ${files.length - 3} more.` : ""} Remove ${files.length === 1 ? "it" : "them"} and take ${files.length === 1 ? "it" : "them"} again.`;
