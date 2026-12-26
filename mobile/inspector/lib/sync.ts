import { digest, CryptoDigestAlgorithm } from "expo-crypto";
import { fetch as expoFetch } from "expo/fetch";
import type { CapturedPhoto, InspectionDraft } from "@pi/domain/inspection";
import { fromApiDraft, isUntouched, keepLocalCopy, pendingPhotos, refusedMessage, reopenIfReturned, sendDraft, waitingPhotos, type ApiDraft } from "@pi/domain/inspection-sync";
import type { Call } from "@pi/mobile-kit/api";
import { ApiError } from "@pi/mobile-kit/api-core";
import { setEvidence } from "./draft-core";
import { changeDraft, loadDraft, markSynced, pendingUpload } from "./drafts";
import { discardFullSize, mediaFile, thumbnailFile } from "./photos";
import { hex, partRange } from "./upload-core";

/**
 * Phone → API (SSOT 71, 141.3, 141.5):
 * 1. Each waiting photo goes up in resumable parts; after a break only the missing parts are sent again. The server
 *    checks size and SHA-256 before the photo counts as evidence; then the full-size copy leaves the phone.
 * 2. The draft goes up with the evidence ids. The server refuses a copy not made from its own (409): the inspector chooses.
 * 3. Submit only after everything is up; the server re-checks completeness with the same rules as the app.
 */

type Slot = { evidenceId: string; parts: { partSize: number; partCount: number } | null };
type Parts = { missing: number[]; status: "UPLOAD_PENDING" | "STORED" | "REFUSED"; refusal?: string };

/** The server refused the file itself (a virus, or not a photo or video). Sending it again would not help. */
class Refused extends Error {}
type PartLink = { uploadUrl: string; contentType: string };

/**
 * A photo's small preview goes up as its thumbnail, so lists elsewhere load quickly on mobile data. Best effort:
 * the photo is already stored and checked, so a failed thumbnail never holds anything up.
 */
async function uploadThumbnail(call: Call, evidenceId: string, photoId: string): Promise<void> {
  try {
    const file = thumbnailFile(photoId);
    if (!file.exists) return;
    const bytes = await file.bytes();
    const sha256 = hex(await digest(CryptoDigestAlgorithm.SHA256, bytes));
    const slot = await call<{ uploadUrl: string; contentType: string }>(`/v1/evidence/${encodeURIComponent(evidenceId)}/thumbnail`, { method: "POST", body: { sizeBytes: bytes.length, sha256 } });
    const res = await expoFetch(slot.uploadUrl, { method: "PUT", headers: { "content-type": slot.contentType }, body: bytes });
    if (res.ok) await call(`/v1/evidence/${encodeURIComponent(evidenceId)}/thumbnail/complete`, { method: "POST" });
  } catch {
    // Lists fall back to the full photo.
  }
}

async function uploadPhoto(call: Call, jobId: string, itemId: string, photo: CapturedPhoto): Promise<string | null> {
  const { id: photoId, name } = photo;
  const file = mediaFile(photo);
  if (!file.exists) return null; // taken on another phone, or already uploaded
  const bytes = await file.bytes();
  let evidenceId = await pendingUpload.get(photoId);
  let missing: number[] | null = null;
  if (evidenceId) {
    try {
      const parts = await call<Parts>(`/v1/evidence/${encodeURIComponent(evidenceId)}/parts`);
      if (parts.status === "REFUSED") throw new Refused(parts.refusal);
      missing = parts.status === "STORED" ? [] : parts.missing;
    } catch (e) {
      // The upload expired or was abandoned on the server: start again.
      if (!(e instanceof ApiError) || ![404, 409].includes(e.status)) throw e;
      await pendingUpload.clear(photoId);
      evidenceId = null;
    }
  }
  if (!evidenceId) {
    const sha256 = hex(await digest(CryptoDigestAlgorithm.SHA256, bytes));
    const slot = await call<Slot>("/v1/evidence/uploads", {
      method: "POST",
      body: { jobId, checklistItemId: itemId, fileName: name.slice(0, 200), contentType: photo.media?.contentType ?? "image/jpeg", sizeBytes: bytes.length, sha256, resumable: true },
    });
    evidenceId = slot.evidenceId;
    await pendingUpload.set(photoId, evidenceId);
    missing = Array.from({ length: slot.parts?.partCount ?? 1 }, (_, i) => i + 1);
  }
  for (const n of missing ?? []) {
    const link = await call<PartLink>(`/v1/evidence/${encodeURIComponent(evidenceId)}/parts/${n}`, { method: "POST" });
    const [start, end] = partRange(bytes.length, n);
    let res: Response;
    try {
      res = await expoFetch(link.uploadUrl, { method: "PUT", headers: { "content-type": link.contentType }, body: bytes.subarray(start, end) });
    } catch {
      throw new ApiError(0, "No connection. Photos and videos will finish uploading when you are back online.", "offline");
    }
    if (!res.ok) throw new ApiError(res.status, `A photo upload was refused (${res.status}). It will be tried again.`, null);
  }
  try {
    await call(`/v1/evidence/${encodeURIComponent(evidenceId)}/complete`, { method: "POST" });
  } catch (e) {
    // Its id is kept, so the next sync asks the server instead of sending the whole file again.
    if (e instanceof ApiError && e.code === "file-refused") throw new Refused(e.message);
    // A part went missing or the checksum did not match: not a draft conflict. Start this photo again next time.
    if (e instanceof ApiError && (e.status === 409 || e.status === 422)) {
      await pendingUpload.clear(photoId);
      throw new ApiError(-1, "A photo did not arrive intact and will be uploaded again.", e.code);
    }
    throw e;
  }
  await pendingUpload.clear(photoId);
  if (!photo.media) await uploadThumbnail(call, evidenceId, photoId);
  discardFullSize(photo);
  return evidenceId;
}

export type SyncOutcome =
  | { ok: true; uploaded: number; waiting: number }
  | { ok: false; kind: "offline" | "conflict" | "error"; message: string };

/** One sync per job at a time. */
const running = new Map<string, Promise<SyncOutcome>>();

/** Uploads waiting photos, then the draft. One sync at a time; edits during a sync are kept (applied to the latest copy). */
export function syncDraft(call: Call, jobId: string): Promise<SyncOutcome> {
  const active = running.get(jobId);
  if (active) return active;
  const job = (async (): Promise<SyncOutcome> => {
    let uploaded = 0;
    const refused: string[] = [];
    try {
      await firstCopy(call, jobId);
      let start = await changeDraft(jobId, (d) => d);
      // Submitted here, but quality review may have sent it back since: then it opens again on this phone.
      if (start.submittedAt) {
        const server = await fetchServerDraft(call, jobId);
        start = await changeDraft(jobId, (d) => reopenIfReturned(d, server));
      }
      if (start.submittedAt) return { ok: true, uploaded: 0, waiting: 0 };
      for (const { itemId, photo } of pendingPhotos(start)) {
        let evidenceId: string | null;
        try {
          evidenceId = await uploadPhoto(call, jobId, itemId, photo);
        } catch (e) {
          if (!(e instanceof Refused)) throw e;
          refused.push(`${photo.name}: ${e.message}`);
          continue; // the others still go up
        }
        if (!evidenceId) continue;
        uploaded += 1;
        await changeDraft(jobId, (d) => setEvidence(d, photo.id, evidenceId));
      }
      const latest = await changeDraft(jobId, (d) => d);
      await sendDraft(latest, {
        put: (body, basedOn) => call(`/v1/inspector/jobs/${encodeURIComponent(jobId)}/draft`, { method: "PUT", body, ...(basedOn ? { headers: { "if-match": `"${basedOn}"` } } : {}) }),
        isConflict: (e) => e instanceof ApiError && e.status === 409,
        server: () => fetchServerDraft(call, jobId),
        remember: (change) => changeDraft(jobId, change),
      });
      await markSynced(jobId, latest.updatedAt);
      if (refused.length > 0) return { ok: false, kind: "error", message: refusedMessage(refused) };
      return { ok: true, uploaded, waiting: waitingPhotos(latest) };
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(-1, e instanceof Error ? e.message : "Sync failed", null);
      if (err.status === 409) return { ok: false, kind: "conflict", message: err.message };
      if (err.status === 0) return { ok: false, kind: "offline", message: "Offline. Your work is saved on this phone and will sync when you reconnect." };
      return { ok: false, kind: "error", message: err.message };
    } finally {
      running.delete(jobId);
    }
  })();
  running.set(jobId, job);
  return job;
}

export type SubmitOutcome = { ok: true } | { ok: false; message: string };

/** Full sync, then submit. The server's problems (same rules as the app) are shown if anything is missing. */
export async function submitInspection(call: Call, jobId: string): Promise<SubmitOutcome> {
  const synced = await syncDraft(call, jobId);
  if (!synced.ok) return { ok: false, message: synced.message };
  if (synced.waiting > 0) return { ok: false, message: `${synced.waiting} photo(s) have no full-size file on this phone. Retake or remove them.` };
  try {
    await call(`/v1/inspector/jobs/${encodeURIComponent(jobId)}/submit`, { method: "POST" });
    await changeDraft(jobId, (d) => ({ ...d, submittedAt: new Date().toISOString(), returned: null }));
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Submit failed" };
  }
}

/** The server's copy, for "use the server version" after a conflict. Photos come back without previews. */
export async function fetchServerDraft(call: Call, jobId: string): Promise<InspectionDraft | null> {
  try {
    return fromApiDraft(await call<ApiDraft>(`/v1/inspector/jobs/${encodeURIComponent(jobId)}/draft`));
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** "Keep mine": the inspector gives up the server's copy, so the next sync may replace it. */
export async function keepMine(call: Call, jobId: string): Promise<void> {
  const server = await fetchServerDraft(call, jobId);
  await changeDraft(jobId, (d) => keepLocalCopy(d, server, new Date().toISOString()));
}

/** A phone that has not worked on this inspection begins with the server's copy, if there is one. */
export async function firstCopy(call: Call, jobId: string): Promise<void> {
  if (!isUntouched(await loadDraft(jobId))) return;
  const server = await fetchServerDraft(call, jobId);
  if (server) await changeDraft(jobId, (d) => (isUntouched(d) ? server : d));
}
