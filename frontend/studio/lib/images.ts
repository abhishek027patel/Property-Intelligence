"use client";

import type { DesignImagePurpose, ShownImage } from "@pi/domain/design-images";
import { api } from "@/lib/designs";

export type ImageList = { available: boolean; limit: number; consent: { version: string; points: readonly string[]; advice: string }; images: ShownImage[] };
const at = (designId: string) => `/v1/designs/${encodeURIComponent(designId)}/images`;

/** Photos kept with a design (backend/contracts/openapi, /v1/designs/{designId}/images). */
export const images = {
  list: async (designId: string) => (await api<ImageList>(at(designId))).data,
  add: async (designId: string, purpose: DesignImagePurpose, consent: string, file: Blob) => (await api<ShownImage>(`${at(designId)}?purpose=${purpose}&consent=${encodeURIComponent(consent)}`, { method: "POST", file })).data,
  content: async (designId: string, id: string) => (await api<Blob>(`${at(designId)}/${encodeURIComponent(id)}/content`, { as: "blob" })).data,
  remove: async (designId: string, id: string) => void (await api(`${at(designId)}/${encodeURIComponent(id)}`, { method: "DELETE" })),
};
