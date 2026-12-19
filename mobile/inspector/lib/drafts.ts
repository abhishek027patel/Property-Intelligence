import Storage from "expo-sqlite/kv-store";
import { useCallback, useEffect, useState } from "react";
import type { InspectionDraft } from "@pi/domain/inspection";
import { newDraft } from "@pi/domain/inspection-sync";

/**
 * Drafts live on the phone first (SQLite, SSOT 141.3) and survive the app closing, a restart or no signal for hours.
 * The server copy is updated by sync; nothing here waits for the network.
 */
const key = (jobId: string) => `draft:${jobId}`;
const cache = new Map<string, InspectionDraft>();
const listeners = new Map<string, Set<(d: InspectionDraft) => void>>();

export async function loadDraft(jobId: string): Promise<InspectionDraft> {
  const cached = cache.get(jobId);
  if (cached) return cached;
  const raw = await Storage.getItem(key(jobId));
  let draft: InspectionDraft;
  try {
    draft = raw ? (JSON.parse(raw) as InspectionDraft) : newDraft(jobId, new Date().toISOString());
  } catch {
    draft = newDraft(jobId, new Date().toISOString());
  }
  cache.set(jobId, draft);
  return draft;
}

export async function saveDraft(draft: InspectionDraft): Promise<void> {
  cache.set(draft.jobId, draft);
  await Storage.setItem(key(draft.jobId), JSON.stringify(draft));
  for (const fn of listeners.get(draft.jobId) ?? []) fn(draft);
}

/** Apply a change to the latest saved draft (never to a stale copy held by a screen). */
export async function changeDraft(jobId: string, change: (d: InspectionDraft) => InspectionDraft): Promise<InspectionDraft> {
  const next = change(await loadDraft(jobId));
  await saveDraft(next);
  return next;
}

/** Job ids with a draft on this phone that is not yet submitted (for the jobs list and background sync). */
export async function draftJobIds(): Promise<string[]> {
  const keys = await Storage.getAllKeys();
  return keys.filter((k) => k.startsWith("draft:")).map((k) => k.slice("draft:".length));
}

/** The draft for one job, kept up to date across screens. */
export function useDraft(jobId: string) {
  const [draft, setDraft] = useState<InspectionDraft | null>(cache.get(jobId) ?? null);
  useEffect(() => {
    let live = true;
    void loadDraft(jobId).then((d) => live && setDraft(d));
    const set = listeners.get(jobId) ?? new Set();
    const fn = (d: InspectionDraft) => setDraft(d);
    set.add(fn);
    listeners.set(jobId, set);
    return () => {
      live = false;
      set.delete(fn);
    };
  }, [jobId]);
  const change = useCallback((fn: (d: InspectionDraft) => InspectionDraft) => changeDraft(jobId, fn), [jobId]);
  return { draft, change };
}

/** Pending resumable uploads: photo id → evidence id, so a broken upload continues where it stopped. */
export const pendingUpload = {
  get: (photoId: string) => Storage.getItem(`upload:${photoId}`),
  set: (photoId: string, evidenceId: string) => Storage.setItem(`upload:${photoId}`, evidenceId),
  clear: (photoId: string) => Storage.removeItem(`upload:${photoId}`),
};

/** The draft version last accepted by the server, so unchanged drafts are not sent again. */
export const lastSynced = (jobId: string) => Storage.getItem(`synced:${jobId}`);
export const markSynced = (jobId: string, updatedAt: string) => Storage.setItem(`synced:${jobId}`, updatedAt);
