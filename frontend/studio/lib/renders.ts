"use client";

import type { RenderCamera, RenderView, ShownRender } from "@pi/domain/design-renders";
import { api } from "@/lib/designs";

export type RenderList = { available: boolean; label: string; perDay: number; left: number; images: ShownRender[] };
export type RenderAsk = Pick<RenderView, "roomId" | "time"> & { roof?: boolean; camera?: RenderCamera | null };
const at = (designId: string) => `/v1/designs/${encodeURIComponent(designId)}/renders`;

/** Photo-quality images of a design (backend/contracts/openapi, /v1/designs/{designId}/renders). */
export const renders = {
  list: async (designId: string) => (await api<RenderList>(at(designId))).data,
  ask: async (designId: string, version: number, view: RenderAsk) => (await api<ShownRender>(at(designId), { method: "POST", body: { version, ...view } })).data,
  content: async (designId: string, id: string) => (await api<Blob>(`${at(designId)}/${encodeURIComponent(id)}/content`, { as: "blob" })).data,
  remove: async (designId: string, id: string) => void (await api(`${at(designId)}/${encodeURIComponent(id)}`, { method: "DELETE" })),
};
