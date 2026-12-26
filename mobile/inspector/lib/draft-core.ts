import { emptyResult, type CapturedPhoto, type InspectionDraft, type ItemResult, type RoomDimension } from "@pi/domain/inspection";

/**
 * Changes to an inspection draft on the phone. Every change stamps `updatedAt`, which names this copy: the API takes the
 * next one only from a device that had it (so a second device never silently overwrites the first one's work).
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
  return { ...d, results, unsent: true };
}

export const checkIn = (d: InspectionDraft, now: string) => (d.checkedInAt ? d : stamp({ ...d, checkedInAt: now }, now));

export function addRoom(d: InspectionDraft, id: string, now: string): InspectionDraft {
  return stamp({ ...d, rooms: [...d.rooms, { id, room: "", lengthM: "", widthM: "", heightM: "" }] }, now);
}

export const updateRoom = (d: InspectionDraft, id: string, patch: Partial<Omit<RoomDimension, "id">>, now: string) =>
  stamp({ ...d, rooms: d.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)) }, now);

export const removeRoom = (d: InspectionDraft, id: string, now: string) => stamp({ ...d, rooms: d.rooms.filter((r) => r.id !== id) }, now);
