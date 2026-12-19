import { emptyResult, type CapturedPhoto, type InspectionDraft, type ItemResult, type RoomDimension } from "@pi/domain/inspection";

/**
 * Changes to an inspection draft on the phone. Every change stamps `updatedAt`, which the API uses to refuse an
 * older copy (so a second device never silently overwrites newer work).
 */
const stamp = (d: InspectionDraft, now: string): InspectionDraft => ({ ...d, updatedAt: now });

export function patchResult(d: InspectionDraft, itemId: string, patch: Partial<ItemResult>, now: string): InspectionDraft {
  const current = d.results[itemId] ?? emptyResult();
  const next: ItemResult = { ...current, ...patch };
  // Choosing "assessed" clears a reason that no longer applies; removing the issue clears what only an issue needs.
  if (patch.coverage === "ASSESSED") next.coverageReason = "";
  if (patch.severity === null) next.noEvidenceReason = "";
  return stamp({ ...d, results: { ...d.results, [itemId]: next } }, now);
}

export const addPhoto = (d: InspectionDraft, itemId: string, photo: CapturedPhoto, now: string) =>
  patchResult(d, itemId, { photos: [...(d.results[itemId]?.photos ?? []), photo] }, now);

export const removePhoto = (d: InspectionDraft, itemId: string, photoId: string, now: string) =>
  patchResult(d, itemId, { photos: (d.results[itemId]?.photos ?? []).filter((p) => p.id !== photoId) }, now);

/** After an upload: the photo now refers to stored, checked evidence. Does not change `updatedAt` (not an edit). */
export function setEvidence(d: InspectionDraft, photoId: string, evidenceId: string): InspectionDraft {
  const results = Object.fromEntries(
    Object.entries(d.results).map(([id, r]) => [id, { ...r, photos: r.photos.map((p) => (p.id === photoId ? { ...p, evidenceId } : p)) }]),
  );
  return { ...d, results };
}

export const checkIn = (d: InspectionDraft, now: string) => (d.checkedInAt ? d : stamp({ ...d, checkedInAt: now }, now));

export function addRoom(d: InspectionDraft, id: string, now: string): InspectionDraft {
  return stamp({ ...d, rooms: [...d.rooms, { id, room: "", lengthM: "", widthM: "", heightM: "" }] }, now);
}

export const updateRoom = (d: InspectionDraft, id: string, patch: Partial<Omit<RoomDimension, "id">>, now: string) =>
  stamp({ ...d, rooms: d.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)) }, now);

export const removeRoom = (d: InspectionDraft, id: string, now: string) => stamp({ ...d, rooms: d.rooms.filter((r) => r.id !== id) }, now);

/** Every photo in the draft that is waiting for upload, with the item it belongs to. */
export function pendingPhotos(d: InspectionDraft): { itemId: string; photo: CapturedPhoto }[] {
  return Object.entries(d.results).flatMap(([itemId, r]) => r.photos.filter((p) => !p.evidenceId).map((photo) => ({ itemId, photo })));
}

/**
 * "Use the server copy" after a conflict: the server's answers win, but photos still waiting on this phone are kept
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
