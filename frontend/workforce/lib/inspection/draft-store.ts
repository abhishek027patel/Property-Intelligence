"use client";

import type { InspectionDraft } from "@pi/domain/inspection";

/**
 * On-device draft storage (SSOT 71: offline-first). Uses localStorage so an inspection survives
 * reloads and lost network. Photos are stored as small thumbnails only; full-size upload needs the
 * evidence service, which does not exist yet. Move to IndexedDB when full-size media is kept offline.
 */

const key = (jobId: string) => `pi.inspection.draft.${jobId}`;

export function newDraft(jobId: string): InspectionDraft {
  return { jobId, checkedInAt: null, results: {}, rooms: [], submittedAt: null, updatedAt: new Date().toISOString(), basedOn: null };
}

export function loadDraft(jobId: string): InspectionDraft {
  try {
    const raw = window.localStorage.getItem(key(jobId));
    if (!raw) return newDraft(jobId);
    const parsed = JSON.parse(raw) as InspectionDraft;
    return parsed && parsed.jobId === jobId ? parsed : newDraft(jobId);
  } catch {
    return newDraft(jobId);
  }
}

export type SaveResult = { ok: true } | { ok: false; reason: "QUOTA" | "UNAVAILABLE" };

export function saveDraft(draft: InspectionDraft): SaveResult {
  try {
    window.localStorage.setItem(key(draft.jobId), JSON.stringify(draft));
    return { ok: true };
  } catch (error) {
    const quota = error instanceof DOMException && (error.name === "QuotaExceededError" || error.code === 22);
    return { ok: false, reason: quota ? "QUOTA" : "UNAVAILABLE" };
  }
}

export function clearDraft(jobId: string): void {
  try {
    window.localStorage.removeItem(key(jobId));
  } catch {
    /* storage unavailable — nothing to clear */
  }
}

/** Downscale a camera photo to a small JPEG data URL for on-device storage. */
export async function makeThumbnail(file: File, maxSize = 480): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.7);
}
