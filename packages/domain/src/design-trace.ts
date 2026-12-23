/**
 * Drawing a home over a picture of its floor plan (studio-3d-plan 4d). The customer marks one length they know, then
 * draws each room and taps its doors and windows. The picture stays on their device. Nothing is read from it, so
 * nothing is guessed from it; every room is "Estimated" until someone measures it (SSOT 137.6).
 */
import { roomTypeOf } from "./design-words.ts";
import { applyDesignPatch, checkDesign, DESIGN_LIMITS, openingLine, sharedLength, wallLine, WALLS, type DesignData, type DesignOpening, type DesignPatchOp, type DesignRoom, type WallLine } from "./design.ts";

export type Point = { x: number; y: number };
export type Trace = { rooms: DesignRoom[]; openings: DesignOpening[] };
export const EMPTY_TRACE: Trace = { rooms: [], openings: [] };
export const TRACE_ROOM_NAMES = ["Living room", "Living and dining", "Kitchen", "Master bedroom", "Bedroom 2", "Bedroom 3", "Master bath", "Bathroom", "Balcony", "Utility", "Passage", "Pooja room", "Study", "Store"] as const;
/** Smaller than this is a slip of the hand, not a room. */
const LEAST = 600;
/** Rooms are drawn inside their walls; edges this near are the two sides of one wall. */
export const WALL_REACH = 300;
const OPENING_MM = { DOOR: 900, WINDOW: 1200 } as const;

/** Millimetres for one dot of the picture, from a line over a known length. Null when the line or length cannot be right. */
export function traceScale(a: Point, b: Point, mm: number): number | null {
  const dots = Math.hypot(a.x - b.x, a.y - b.y);
  return dots >= 8 && mm >= 300 && mm <= DESIGN_LIMITS.planMm ? mm / dots : null;
}
/** "3.6", "3.6 m", "3600", "3600 mm", "12 ft", 11'10", 11 ft 10 in: a length in mm. A bare number up to 30 is metres. Null: not a length. */
export function lengthIn(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/,/g, ""), feet = /^(\d+(?:\.\d+)?) ?(?:'|’|ft|feet|foot)(?: ?(\d+(?:\.\d+)?) ?(?:"|”|''|in|inch|inches)?)?$/.exec(t);
  if (feet) return Math.round(Number(feet[1]) * 304.8 + Number(feet[2] ?? 0) * 25.4);
  const m = /^(\d+(?:\.\d+)?) ?(mm|cm|m|metres?|meters?)?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]), unit = m[2] ?? (n <= 30 ? "m" : "mm"), mm = Math.round(n * (unit === "mm" ? 1 : unit === "cm" ? 10 : 1000));
  return mm > 0 ? mm : null;
}

const hit = (a: DesignRoom, b: DesignRoom) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.depth - 1 && b.y < a.y + a.depth - 1;
const round = (n: number) => Math.round(n / 10) * 10;
const near = (v: number, stops: number[]) => stops.filter((s) => Math.abs(s - v) <= WALL_REACH).sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0];

/** A room between two corners, in mm. Its edges join edges of rooms already drawn, so a wall is one line. */
export function traceRoom(t: Trace, id: string, name: string, a: Point, b: Point): { trace: Trace } | { problem: string } {
  let [l, r, u, d] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)].map(round) as [number, number, number, number];
  if (r - l < LEAST || d - u < LEAST) return { problem: "That is too small for a room. Drag from one corner of the room to the opposite one." };
  if (t.rooms.length >= DESIGN_LIMITS.rooms) return { problem: `A design can have up to ${DESIGN_LIMITS.rooms} rooms.` };
  // Only rooms on the other side of this edge or in line with it: a room far away must not pull it.
  const xs = t.rooms.filter((o) => o.y < d + WALL_REACH && u < o.y + o.depth + WALL_REACH).flatMap((o) => [o.x, o.x + o.width]), ys = t.rooms.filter((o) => o.x < r + WALL_REACH && l < o.x + o.width + WALL_REACH).flatMap((o) => [o.y, o.y + o.depth]);
  [l, r, u, d] = [near(l, xs) ?? l, near(r, xs) ?? r, near(u, ys) ?? u, near(d, ys) ?? d];
  if (r - l < LEAST || d - u < LEAST) return { problem: "That is too small for a room. Drag from one corner of the room to the opposite one." };
  const room: DesignRoom = { id, name, type: roomTypeOf(name), x: l, y: u, width: r - l, depth: d - u, ceilingHeight: null, measurement: "ESTIMATED" };
  if (Math.max(room.width, room.depth) > DESIGN_LIMITS.roomMm) return { problem: `A room can be up to ${DESIGN_LIMITS.roomMm / 1000} m long. Check the length you marked.` };
  const over = t.rooms.find((o) => hit(room, o));
  return over ? { problem: `That covers ${over.name}. Draw rooms side by side; an L-shaped room is two rooms.` } : { trace: { ...t, rooms: [...t.rooms, room] } };
}

/** Changes a drawn room: its name, its size as printed on the plan, or its place. Its doors stay on it where they still fit. */
export function editRoom(t: Trace, id: string, set: Partial<Pick<DesignRoom, "name" | "width" | "depth" | "x" | "y">>): { trace: Trace } | { problem: string } {
  const was = t.rooms.find((r) => r.id === id);
  if (!was) return { problem: "That room is no longer in the drawing." };
  const room = { ...was, ...set, ...(set.name === undefined ? {} : { type: roomTypeOf(set.name) }) };
  if (room.width < LEAST || room.depth < LEAST || Math.max(room.width, room.depth) > DESIGN_LIMITS.roomMm) return { problem: `A room is between ${LEAST / 1000} and ${DESIGN_LIMITS.roomMm / 1000} m long.` };
  // Rooms joined to an edge that moved go with it, so typing a printed size does not break the plan apart.
  const dx = room.width - was.width, dy = room.depth - was.depth, right = was.x + was.width, below = was.y + was.depth, resized = set.width !== undefined || set.depth !== undefined;
  const rooms = t.rooms.map((r) => (r.id === id ? room : resized ? { ...r, x: r.x >= right - 1 ? r.x + dx : r.x, y: r.y >= below - 1 ? r.y + dy : r.y } : r)), over = rooms.find((r) => r.id !== id && hit(room, r));
  if (over) return { problem: `${room.name} would cover ${over.name}.` };
  return { trace: { rooms, openings: t.openings.filter((o) => { const r = rooms.find((x) => x.id === o.roomId)!; return o.offset + o.width <= (o.wall === "N" || o.wall === "S" ? r.width : r.depth); }) } };
}
export const dropRoom = (t: Trace, id: string): Trace => ({ rooms: t.rooms.filter((r) => r.id !== id), openings: t.openings.filter((o) => o.roomId !== id) });
/** A free place for a room added without drawing: to the right of everything. */
export const freeCorner = (t: Trace): Point => ({ x: Math.max(0, ...t.rooms.map((r) => r.x + r.width)), y: Math.min(...(t.rooms.length ? t.rooms.map((r) => r.y) : [0])) });

/** A door or window on the wall nearest to a tap, centred on it. */
export function traceOpening(t: Trace, id: string, kind: "DOOR" | "WINDOW", at: Point): { trace: Trace } | { problem: string } {
  const walls = t.rooms.flatMap((r) => WALLS.map((wall) => {
    const l = wallLine(r, wall), [along, off] = l.across === "x" ? [at.x, at.y] : [at.y, at.x], outside = Math.max(l.from - along, 0, along - l.to);
    return { r, wall, l, along, far: Math.hypot(off - l.at, outside) };
  })).sort((a, b) => a.far - b.far), w = walls[0];
  if (!w || w.far > 500) return { problem: `Tap on the wall where the ${kind.toLowerCase()} is.` };
  const length = w.l.to - w.l.from, width = Math.min(OPENING_MM[kind], length - 100), offset = Math.round(Math.min(Math.max(w.along - w.l.from - width / 2, 50), length - width - 50)), opening: DesignOpening = { id, roomId: w.r.id, kind, wall: w.wall, offset, width };
  const line = openingLine(opening, w.r);
  const clash = (l: WallLine) => l.across === line.across && Math.abs(l.at - line.at) <= 1 && Math.min(l.to, line.to) - Math.max(l.from, line.from) > -50;
  if (t.openings.some((o) => clash(openingLine(o, t.rooms.find((r) => r.id === o.roomId)!)))) return { problem: "There is already a door or window there." };
  if (kind === "WINDOW" && t.rooms.some((r) => r !== w.r && WALLS.some((x) => sharedLength(wallLine(r, x), line) > 1))) return { problem: "That wall is between two rooms. Windows go on outside walls." };
  return { trace: { ...t, openings: [...t.openings, opening] } };
}

/** The drawing as a design, its corner at 0,0; or why it cannot be saved yet. */
export function traceOps(t: Trace): { ops: DesignPatchOp[]; summary: string } | { problem: string } {
  if (!t.rooms.length) return { problem: "Draw at least one room first." };
  const x = Math.min(...t.rooms.map((r) => r.x)), y = Math.min(...t.rooms.map((r) => r.y)), ops: DesignPatchOp[] = [...t.rooms.map((r): DesignPatchOp => ({ op: "addRoom", room: { ...r, x: r.x - x, y: r.y - y } })), ...t.openings.map((opening): DesignPatchOp => ({ op: "addOpening", opening }))];
  const empty: DesignData = { rooms: [], openings: [], items: [], style: null }, next = applyDesignPatch(empty, ops), wrong = [...next.problems, ...checkDesign(next.data).errors][0];
  if (wrong) return { problem: wrong.message };
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`, doors = t.openings.filter((o) => o.kind === "DOOR").length, windows = t.openings.length - doors;
  return { ops, summary: `You drew ${n(t.rooms.length, "room")}, ${n(doors, "door")} and ${n(windows, "window")} from your floor plan.` };
}
