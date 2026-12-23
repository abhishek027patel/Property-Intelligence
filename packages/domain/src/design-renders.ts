/**
 * Photo-quality images of a design (studio-3d-plan phase 5, SSOT 137.10). A worker with Blender makes them from the same
 * numbers the 3D view draws, so they show the same furniture and finishes. Every image is conceptual: never a photo of
 * the finished home. The same view of the same design is never made twice, and only an image that was made, or is still
 * being made, counts against the customer's day.
 */
import type { DesignData } from "./design.ts";
import { mayAskForImage } from "./product-ask.ts";
import { TIMES, type TimeOfDay } from "./design-lights.ts";

export const RENDER_STATES = ["QUEUED", "RENDERING", "READY", "FAILED", "DELETED"] as const;
export type RenderState = (typeof RENDER_STATES)[number];
/** Part of what makes an image the same: raise it when the worker's pictures would look different. */
export const RENDER_LOOK = "1";
export const RENDER_SIZE = { width: 1600, height: 900 } as const;
export const RENDER_LABEL = "Conceptual image";
/** Tries for one image; how long a worker may keep it; how long it may wait to be started. */
export const RENDER_LIMITS = { tries: 2, leaseMinutes: 45, waitHours: 12, perDay: 5 } as const;

type Point = [number, number, number];
/** In metres, as the 3D view has it: plan x, up, plan y. fov: degrees from top to bottom. */
export type RenderCamera = { eye: Point; at: Point; fov: number };
/** roomId null: the whole home. camera null: the usual view of that room or home. roof: only for the whole home. */
export type RenderView = { roomId: string | null; camera: RenderCamera | null; roof: boolean; time: TimeOfDay };

export type DesignRender = {
  id: string; designId: string; ownerId: string; version: number; view: RenderView;
  /** What the image shows, as one short code: design data, product files, view and look. */
  key: string;
  state: RenderState; tries: number; createdAt: string;
  /** The worker that has it now, and until when. */
  lease: { id: string; until: string } | null;
  file: { objectKey: string; type: string; width: number; height: number; bytes: number } | null;
  readyAt: string | null;
  /** Deleted before anyone started on it: does not count. */
  unused?: true;
};
/** For the owner's screen: no storage names, no lease. */
export const shownRender = ({ id, version, view, state, createdAt, readyAt }: DesignRender) => ({ id, version, view, state, createdAt, readyAt });
export type ShownRender = ReturnType<typeof shownRender>;
export const clearedRender = (r: DesignRender): DesignRender => ({ ...r, ...(r.state === "QUEUED" && r.tries === 0 ? { unused: true as const } : {}), state: "DELETED", key: "", lease: null, file: null, view: { roomId: null, camera: null, roof: false, time: "DAY" } });

/** Steps so small that nobody sees them, so that nearly the same view is the same image. Null when the camera is nowhere near the home. */
export function tidyView(data: DesignData, v: RenderView): RenderView | null {
  if (!TIMES.includes(v.time) || (v.roomId !== null && !data.rooms.some((r) => r.id === v.roomId))) return null;
  const roof = v.roomId === null && v.roof, c = v.camera;
  if (!c) return { ...v, roof };
  const all = [...c.eye, ...c.at, c.fov];
  if (!all.every(Number.isFinite) || !data.rooms.length) return null;
  // Inside a room the camera turns around a point just in front of it: keep the direction, one metre ahead.
  const way = c.at.map((n, i) => n - c.eye[i]!) as Point, long = Math.hypot(...way);
  if (long < 1e-6) return null;
  const step = (n: number, by: number) => Math.round(n / by) * by, clean = (n: number) => Number(n.toFixed(3));
  const eye = c.eye.map((n) => clean(step(n, 0.05))) as Point, far = Math.max(1, long);
  const at = eye.map((n, i) => clean(step(n + (way[i]! / long) * far, 0.02))) as Point;
  const x0 = Math.min(...data.rooms.map((r) => r.x)) / 1000, x1 = Math.max(...data.rooms.map((r) => r.x + r.width)) / 1000, z0 = Math.min(...data.rooms.map((r) => r.y)) / 1000, z1 = Math.max(...data.rooms.map((r) => r.y + r.depth)) / 1000;
  const room = 6 * Math.max(x1 - x0, z1 - z0, 3);
  if (eye[0] < x0 - room || eye[0] > x1 + room || eye[2] < z0 - room || eye[2] > z1 + room || eye[1] < 0.05 || eye[1] > room) return null;
  return { roomId: v.roomId, roof, time: v.time, camera: { eye, at, fov: Math.round(Math.min(90, Math.max(20, c.fov))) } };
}

/** What a worker may know: sizes, kinds and looks. Names people typed stay here. */
export const renderData = (d: DesignData): DesignData => ({ ...d, rooms: d.rooms.map((r) => ({ ...r, name: "" })), items: d.items.map((i) => ({ ...i, name: "" })), style: d.style && { ...d.style, notes: "" } });

/** A worker that stopped, or a queue nobody works on, must not keep a customer waiting for ever. */
export function settledRender(r: DesignRender, now: Date): DesignRender {
  if (r.state === "RENDERING" && r.lease && Date.parse(r.lease.until) <= now.getTime()) return triedRender(r);
  if (r.state === "QUEUED" && now.getTime() - Date.parse(r.createdAt) > RENDER_LIMITS.waitHours * 3_600_000) return { ...r, state: "FAILED", lease: null };
  return r;
}
/** After a try that gave no image: once more, then it has failed. */
export const triedRender = (r: DesignRender): DesignRender => ({ ...r, lease: null, state: r.tries >= RENDER_LIMITS.tries ? "FAILED" : "QUEUED" });
export const isWaiting = (r: { state: RenderState }) => r.state === "QUEUED" || r.state === "RENDERING";

/** The customer's day in India, whatever the server's clock is set to. */
export const renderDay = (at: string | Date) => new Date(new Date(at).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
/** Images that count today. A failed one never does; a deleted one does when work on it had begun. */
export const usedToday = (all: readonly Pick<DesignRender, "id" | "state" | "createdAt" | "unused">[], now: Date) =>
  all.filter((r) => r.state !== "FAILED" && !r.unused && renderDay(r.createdAt) === renderDay(now)).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

/** "Make a realistic photo of the living room at night". Null when the message is about something else. */
export function readRenderAsk(data: DesignData, text: string): { roomId: string | null | undefined; time: TimeOfDay | null } | null {
  const t = text.trim().toLowerCase();
  if (!mayAskForImage(t)) return null;
  const word = (w: string) => new RegExp(`(^|[^a-z0-9])${w.replace(/[^a-z0-9 ]/g, ".")}([^a-z0-9]|$)`).test(t);
  const named = [...data.rooms].sort((a, b) => b.name.length - a.name.length).find((r) => r.name.trim() && word(r.name.trim().toLowerCase()));
  const kind = ROOM_WORDS.find(([w]) => w.test(t)), room = named ?? (kind && data.rooms.find((r) => r.type === kind[1]));
  const time: TimeOfDay | null = /\b(night|dark)\b/.test(t) ? "NIGHT" : /\b(evening|sunset|dusk)\b/.test(t) ? "EVENING" : /\b(day ?(time|light)?|morning|afternoon)\b/.test(t) ? "DAY" : null;
  return { roomId: room ? room.id : /\b(whole|entire|full|home|house|flat|apartment|from above|top view)\b/.test(t) ? null : undefined, time };
}
const ROOM_WORDS: [RegExp, DesignData["rooms"][number]["type"]][] = [[/\bkitchen\b/, "KITCHEN"], [/\bbath ?room|toilet|washroom\b/, "BATHROOM"], [/\bbed ?room\b/, "BEDROOM"], [/\bbalcony\b/, "BALCONY"], [/\b(living|hall|drawing) ?(room)?\b/, "LIVING"], [/\bdining\b/, "DINING"], [/\bstudy|office\b/, "STUDY"]];
