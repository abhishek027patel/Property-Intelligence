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
  return { ...data, results, basedOn: data.updatedAt };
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
  // A submitted copy was on the server first, so any other moment there is somebody's later work.
  const base = sameMoment(server.updatedAt, local.updatedAt) ? local : takeServerCopy(local, server);
  return { ...base, submittedAt: null, returned: server.returned ?? null, basedOn: server.updatedAt };
}

/** Photos taken but not yet uploaded. */
export function waitingPhotos(draft: InspectionDraft): number {
  return Object.values(draft.results).reduce((n, r) => n + r.photos.filter((p) => !p.evidenceId).length, 0);
}

export function newDraft(jobId: string, now: string): InspectionDraft {
  return { jobId, checkedInAt: null, results: {}, rooms: [], submittedAt: null, updatedAt: now, basedOn: null };
}

const sameMoment = (a: string | null | undefined, b: string) => Boolean(a) && Date.parse(a!) === Date.parse(b);

/**
 * The server's rule: a draft replaces the stored one only if it was made from it (`basedOn`), or is the same copy sent
 * again. Clocks do not decide: an empty draft made a moment ago on a second device is not newer work.
 */
export const mayReplaceDraft = (stored: string, sent: string, basedOn: string | null) => sameMoment(basedOn, stored) || sameMoment(sent, stored);

/** Made on this device and not worked on. It gives way to what the server has, and is never sent. */
export const isUntouched = (d: InspectionDraft) => !d.basedOn && !d.checkedInAt && !d.submittedAt && d.rooms.length === 0 && Object.keys(d.results).length === 0;

/** Nothing the server does not have. */
const nothingToSend = (d: InspectionDraft) => isUntouched(d) || (!d.unsent && sameMoment(d.basedOn, d.updatedAt));

/**
 * Sends a draft with the copy it was made from. When only the answer of an earlier try was lost, the server's copy is
 * one of ours, and the draft goes on from there. Anything else the server has is another device's work: the conflict
 * is passed on, and the inspector chooses.
 */
export async function sendDraft(draft: InspectionDraft, door: {
  put: (body: ApiDraft, basedOn: string | null) => Promise<unknown>;
  isConflict: (error: unknown) => boolean;
  server: () => Promise<InspectionDraft | null>;
  /** Changes the copy kept on the device, without counting it as an edit. */
  remember: (change: (d: InspectionDraft) => InspectionDraft) => Promise<unknown> | void;
}): Promise<void> {
  if (nothingToSend(draft)) return;
  const at = draft.updatedAt, earlier = draft.attempts ?? [];
  await door.remember((d) => ({ ...d, attempts: [...(d.attempts ?? []).filter((x) => x !== at), at].slice(-20) }));
  try {
    await door.put(toApiDraft(draft), draft.basedOn ?? null);
  } catch (error) {
    if (!door.isConflict(error)) throw error;
    const server = await door.server();
    if (!server || server.submittedAt || !earlier.some((x) => sameMoment(x, server.updatedAt))) throw error;
    await door.put(toApiDraft(draft), server.updatedAt);
  }
  await door.remember((d) => ({ ...d, basedOn: at, attempts: [], unsent: false }));
}

/** "Keep mine" after a conflict: this device's copy may now replace the server's, which the inspector has chosen to give up. */
export const keepLocalCopy = (local: InspectionDraft, server: InspectionDraft | null, now: string): InspectionDraft => ({ ...local, basedOn: server?.updatedAt ?? null, updatedAt: now });

export const severityLabel: Record<Severity, string> = { CRITICAL: "Critical", HIGH: "High", MEDIUM: "Medium", LOW: "Low" };

/** What an inspector reads when the server refused files: which ones, why, and what to do. */
export const refusedMessage = (files: string[]) =>
  `${files.length === 1 ? "One file was" : `${files.length} files were`} not accepted. Everything else is saved. ${files.slice(0, 3).join(" ")}${files.length > 3 ? ` And ${files.length - 3} more.` : ""} Remove ${files.length === 1 ? "it" : "them"} and take ${files.length === 1 ? "it" : "them"} again.`;
