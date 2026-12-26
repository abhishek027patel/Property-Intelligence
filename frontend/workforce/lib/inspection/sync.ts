"use client";

import type { CapturedPhoto, InspectionDraft } from "@pi/domain/inspection";
import { fromApiDraft, refusedMessage, reopenIfReturned, sendDraft, takeServerCopy, waitingPhotos, type ApiDraft } from "@pi/domain/inspection-sync";
import { api, ApiError } from "@/lib/api/client";
import { deletePhoto, getPhoto } from "@/lib/inspection/photo-store";

/**
 * Sync between the inspector's device and the API (SSOT 71, 141.5):
 * 1. Each full-size photo: request a signed upload link → PUT the file → server checks size and SHA-256.
 * 2. Then the draft goes up with the evidence ids. The server refuses a draft not made from its own copy (409).
 * 3. Submit only after everything is up; the server re-checks completeness with the same rules.
 * Work stays on the device until each step succeeds, so a dropped connection loses nothing.
 */

const ACCEPTED = ["image/jpeg", "image/png", "image/heic"];
const MAX_BYTES = 25 * 1024 * 1024;

export type SyncOutcome =
  | { ok: true; draft: InspectionDraft; uploaded: number; waiting: number }
  | { ok: false; kind: "offline" | "conflict" | "error"; message: string; draft: InspectionDraft };

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Converts formats the evidence store does not accept (or oversize photos) to JPEG. */
async function uploadable(blob: Blob): Promise<Blob> {
  if (ACCEPTED.includes(blob.type) && blob.size <= MAX_BYTES) return blob;
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not convert photo"))), "image/jpeg", 0.9));
}

/** Files the server refused (a virus, or not a photo): not sent again while this page is open. */
const refusals = new Map<string, string>();

async function uploadPhoto(jobId: string, itemId: string, photo: CapturedPhoto): Promise<string | null> {
  const pending = await getPhoto(photo.id);
  if (!pending) return null; // preview only (taken before sync existed): cannot be uploaded
  const blob = await uploadable(pending.blob);
  const sha256 = await sha256Hex(blob);
  const slot = await api<{ evidenceId: string; uploadUrl: string }>("/v1/evidence/uploads", {
    method: "POST",
    body: { jobId, checklistItemId: itemId, fileName: photo.name.slice(0, 200) || "photo.jpg", contentType: blob.type, sizeBytes: blob.size, sha256 },
  });
  const put = await fetch(slot.data.uploadUrl, { method: "PUT", headers: { "content-type": blob.type }, body: blob });
  if (!put.ok) throw new ApiError(put.status, `Photo upload failed (${put.status})`, []);
  await api(`/v1/evidence/${encodeURIComponent(slot.data.evidenceId)}/complete`, { method: "POST" });
  await deletePhoto(photo.id); // the server has it now; free device space
  return slot.data.evidenceId;
}

// The draft conversion is shared with the mobile app (@pi/domain/inspection-sync).
export { reopenIfReturned, takeServerCopy, waitingPhotos };

/** Changes the copy kept on this device without counting it as an edit. */
export type Remember = (change: (d: InspectionDraft) => InspectionDraft) => void;

/** Uploads waiting photos, then the draft. Returns the draft with evidence ids filled in. */
export async function syncDraft(draft: InspectionDraft, remember: Remember): Promise<SyncOutcome> {
  if (!navigator.onLine) return { ok: false, kind: "offline", message: "Offline — your work is safe on this device and will sync when you reconnect.", draft };
  let next = draft;
  let uploaded = 0;
  const refused: string[] = [];
  try {
    for (const [itemId, result] of Object.entries(draft.results)) {
      for (const photo of result.photos) {
        if (photo.evidenceId) continue;
        let evidenceId: string | null = null;
        try {
          if (!refusals.has(photo.id)) evidenceId = await uploadPhoto(draft.jobId, itemId, photo);
        } catch (e) {
          if (!(e instanceof ApiError) || e.code !== "file-refused") throw e;
          refusals.set(photo.id, e.message);
        }
        const why = refusals.get(photo.id);
        if (why) refused.push(`${photo.name}: ${why}`); // the others still go up
        if (!evidenceId) continue;
        uploaded += 1;
        const r = next.results[itemId];
        if (!r) continue;
        next = { ...next, unsent: true, results: { ...next.results, [itemId]: { ...r, photos: r.photos.map((p) => (p.id === photo.id ? { ...p, evidenceId } : p)) } } };
      }
    }
    await sendDraft(next, {
      put: (body, basedOn) => api(`/v1/inspector/jobs/${encodeURIComponent(draft.jobId)}/draft`, { method: "PUT", body, ...(basedOn ? { headers: { "if-match": `"${basedOn}"` } } : {}) }),
      isConflict: (e) => e instanceof ApiError && e.status === 409,
      server: () => fetchServerDraft(draft.jobId),
      remember: (change) => { next = change(next); remember(change); },
    });
    if (refused.length > 0) return { ok: false, kind: "error", message: refusedMessage(refused), draft: next };
    return { ok: true, draft: next, uploaded, waiting: waitingPhotos(next) };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return { ok: false, kind: "conflict", message: e.message, draft: next };
    if (e instanceof ApiError && e.status === 0) return { ok: false, kind: "offline", message: e.message, draft: next };
    return { ok: false, kind: "error", message: e instanceof Error ? e.message : "Sync failed", draft: next };
  }
}

export type SubmitOutcome = { ok: true; draft: InspectionDraft } | { ok: false; message: string; problems: string[]; draft: InspectionDraft };

/** Full sync, then submit. The server re-checks completeness and returns the same problems the app shows. */
export async function submitInspection(draft: InspectionDraft, remember: Remember): Promise<SubmitOutcome> {
  const synced = await syncDraft(draft, remember);
  if (!synced.ok) return { ok: false, message: synced.message, problems: [], draft: synced.draft };
  if (synced.waiting > 0) {
    return { ok: false, message: `${synced.waiting} photo(s) are previews only and cannot be uploaded. Retake them or remove them.`, problems: [], draft: synced.draft };
  }
  try {
    await api(`/v1/inspector/jobs/${encodeURIComponent(draft.jobId)}/submit`, { method: "POST" });
    return { ok: true, draft: { ...synced.draft, submittedAt: new Date().toISOString(), returned: null } };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Submit failed", problems: e instanceof ApiError ? e.problems : [], draft: synced.draft };
  }
}

/** The server's copy, for "use the server version" after a conflict. Photos come back without previews. */
export async function fetchServerDraft(jobId: string): Promise<InspectionDraft | null> {
  try {
    const { data } = await api<ApiDraft>(`/v1/inspector/jobs/${encodeURIComponent(jobId)}/draft`);
    return fromApiDraft(data);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}
