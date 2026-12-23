/**
 * Arranging rooms and placing doors and windows (SSOT 137.4, 137.6). An inspection measures rooms, not how they
 * connect, so the owner joins them up: by dragging or in the chat. Pure geometry; the editor writes what happened.
 */
import { footprint, hangs, ITEM_TYPES, openingLine, roomGroups, sharedLength, sharedWall, wallLine, type DesignData, type DesignItem, type DesignOpening, type DesignPatchOp, type DesignRoom, type OpeningKind, type Wall } from "./design.ts";

/** Clear space between rooms that are not joined, so nobody reads them as neighbours. */
const GAP = 900;
/** Two rooms count as neighbours only when they share enough wall for a door. */
const JOIN = 800;

/** Places rooms in rows with gaps, about as wide as they are tall. */
export function layInRows(rooms: readonly { width: number; depth: number }[], from = { x: 0, y: 0 }, atLeast = 0): { x: number; y: number }[] {
  const rowWidth = Math.max(atLeast, ...rooms.map((r) => r.width), Math.sqrt(rooms.reduce((s, r) => s + (r.width + GAP) * (r.depth + GAP), 0)) * 1.25);
  let x = 0, y = 0, tallest = 0;
  return rooms.map((r) => {
    if (x > 0 && x + r.width > rowWidth) {
      x = 0;
      y += tallest + GAP;
      tallest = 0;
    }
    const at = { x: from.x + x, y: from.y + y };
    x += r.width + GAP;
    tallest = Math.max(tallest, r.depth);
    return at;
  });
}

const hit = (a: DesignRoom, b: DesignRoom, gap = 0) => a.x < b.x + b.width + gap - 1 && b.x < a.x + a.width + gap - 1 && a.y < b.y + b.depth + gap - 1 && b.y < a.y + a.depth + gap - 1;

/** Rooms not joined to any other. Only in a home whose arrangement is still open are they moved out of the way. */
const looseRooms = (data: DesignData, except: string[] = []) => (data.layout ? roomGroups(data.rooms).filter((g) => g.length === 1 && !except.includes(g[0]!.id)).map((g) => g[0]!) : []);

/**
 * Moves a room, and any loose rooms it lands on (or next to) out of the way. Null when a room that is already joined up,
 * or belongs to a finished plan, stands there; `blockedBy` says which.
 */
export function moveRoomOps(data: DesignData, id: string, x: number, y: number): { ops: DesignPatchOp[] } | { blockedBy: DesignRoom } {
  const room = data.rooms.find((r) => r.id === id)!, moved = { ...room, x: Math.round(x), y: Math.round(y) };
  const loose = looseRooms(data, [id]);
  const others = data.rooms.filter((r) => r.id !== id);
  // A loose room it touches is being joined to it on purpose; one it covers is in the way.
  const blocked = others.find((r) => hit(moved, r) && !loose.includes(r));
  if (blocked) return { blockedBy: blocked };
  const near = loose.filter((r) => hit(moved, r) || (hit(moved, r, GAP / 2) && !sharedWall(moved, r)));
  const stay = [moved, ...others.filter((r) => !near.includes(r))];
  const left = Math.min(...stay.map((r) => r.x)), right = Math.max(...stay.map((r) => r.x + r.width)), bottom = Math.max(...stay.map((r) => r.y + r.depth));
  const at = layInRows(near, { x: left, y: bottom + GAP }, right - left);
  return { ops: [{ op: "moveRoom", id, x: moved.x, y: moved.y }, ...near.map((r, i): DesignPatchOp => ({ op: "moveRoom", id: r.id, ...at[i]! }))] };
}

/** A room's place against one side of another: corners lined up first, then lined up with a neighbour. */
export function besideOps(data: DesignData, room: DesignRoom, other: DesignRoom, side: Wall): { ops: DesignPatchOp[] } | { blockedBy: DesignRoom | null } {
  const loose = new Set([room.id, ...looseRooms(data, [other.id]).map((r) => r.id)]);
  const fixed = data.rooms.filter((r) => !loose.has(r.id));
  const alongX = side === "N" || side === "S";
  const size = alongX ? room.width : room.depth, start = alongX ? other.x : other.y, length = alongX ? other.width : other.depth;
  const edges = fixed.filter((r) => r.id !== other.id).flatMap((r) => (alongX ? [r.x, r.x + r.width] : [r.y, r.y + r.depth]));
  const stops = [start, start + length - size, ...edges, ...edges.map((e) => e - size)].filter((s) => Math.min(s + size, start + length) - Math.max(s, start) >= Math.min(JOIN, size, length));
  const at = side === "E" ? other.x + other.width : side === "W" ? other.x - room.width : side === "S" ? other.y + other.depth : other.y - room.depth;
  let blockedBy: DesignRoom | null = null;
  for (const s of stops) {
    const place = alongX ? { x: s, y: at } : { x: at, y: s };
    const wall = fixed.find((r) => r.id !== room.id && hit({ ...room, ...place }, r));
    if (wall) { blockedBy ??= wall; continue; }
    // Then lay every loose room out again underneath, so the plan stays small while it is being put together.
    const stay = [...fixed.filter((r) => r.id !== room.id), { ...room, ...place }];
    const rest = data.rooms.filter((r) => loose.has(r.id) && r.id !== room.id);
    const left = Math.min(...stay.map((r) => r.x)), right = Math.max(...stay.map((r) => r.x + r.width)), bottom = Math.max(...stay.map((r) => r.y + r.depth));
    const rows = layInRows(rest, { x: left, y: bottom + GAP }, right - left);
    return { ops: [{ op: "moveRoom", id: room.id, ...place }, ...rest.map((r, i): DesignPatchOp => ({ op: "moveRoom", id: r.id, ...rows[i]! }))] };
  }
  return { blockedBy };
}

/** The shortest patch from one arrangement to another: each room's turns, then its final place. */
export function arrangementOps(from: DesignData, to: DesignData, turns: Readonly<Record<string, number>>): DesignPatchOp[] {
  return to.rooms.flatMap((r): DesignPatchOp[] => {
    const was = from.rooms.find((x) => x.id === r.id)!, n = (turns[r.id] ?? 0) % 4;
    return [...Array.from({ length: n }, (): DesignPatchOp => ({ op: "turnRoom", id: r.id })), ...(was.x !== r.x || was.y !== r.y ? [{ op: "moveRoom" as const, id: r.id, x: r.x, y: r.y }] : [])];
  });
}

/** While dragging: the nearest place where the room's edges line up with another room's, within `reach` mm. */
export function snapRoom(data: DesignData, id: string, x: number, y: number, reach = 350): { x: number; y: number } {
  const room = data.rooms.find((r) => r.id === id)!, others = data.rooms.filter((r) => r.id !== id);
  const near = (v: number, stops: number[]) => [...stops.filter((s) => Math.abs(s - v) <= reach).map((s) => ({ at: s, far: Math.abs(s - v) })), { at: v, far: reach }];
  const nearY = others.filter((r) => y < r.y + r.depth + reach && r.y < y + room.depth + reach), nearX = others.filter((r) => x < r.x + r.width + reach && r.x < x + room.width + reach);
  const xs = near(x, nearY.flatMap((r) => [r.x + r.width, r.x - room.width, r.x, r.x + r.width - room.width])), ys = near(y, nearX.flatMap((r) => [r.y + r.depth, r.y - room.depth, r.y, r.y + r.depth - room.depth]));
  const places = xs.flatMap((a) => ys.map((b) => ({ x: Math.round(a.at), y: Math.round(b.at), far: a.far + b.far }))).sort((a, b) => a.far - b.far);
  // A place that covers no other room comes first, so a room drops into a gap it just fits.
  const { x: px, y: py } = places.find((p) => !others.some((r) => hit({ ...room, x: p.x, y: p.y }, r))) ?? places[0]!;
  return { x: px, y: py };
}

/* ---------- Doors and windows ---------- */

const DOOR_CLEAR = 800;
type Span = { from: number; to: number };

/** The parts of a wall that face another room, and the parts that face outside. */
export function wallParts(data: DesignData, room: DesignRoom, wall: Wall): { shared: (Span & { room: DesignRoom })[]; outer: Span[] } {
  const line = wallLine(room, wall);
  const shared = data.rooms.flatMap((r) => { const s = r.id === room.id ? null : sharedWall(room, r); return s?.wall === wall ? [{ from: s.from, to: s.to, room: r }] : []; }).sort((a, b) => a.from - b.from);
  const outer: Span[] = [];
  let at = line.from;
  for (const s of shared) {
    if (s.from > at) outer.push({ from: at, to: s.from });
    at = Math.max(at, s.to);
  }
  if (line.to > at) outer.push({ from: at, to: line.to });
  return { shared, outer };
}

/** Items standing where a door swings (either side), or tall ones in front of a window. */
export function itemsInTheWay(data: DesignData, o: DesignOpening): DesignItem[] {
  const room = data.rooms.find((r) => r.id === o.roomId)!, l = openingLine(o, room), d = o.kind === "WINDOW" ? 300 : DOOR_CLEAR;
  const z = l.across === "x" ? { x: l.from, y: l.at - d, w: o.width, h: 2 * d } : { x: l.at - d, y: l.from, w: 2 * d, h: o.width };
  // Only rooms on this wall: another room's furniture within reach of the zone is behind its own wall.
  const beside = new Set([room.id, ...wallParts(data, room, o.wall).shared.filter((s) => s.from < l.to && l.from < s.to).map((s) => s.room.id)]);
  return data.items.filter((i) => {
    if (!beside.has(i.roomId) || ("overlay" in ITEM_TYPES[i.type] && !hangs(i.type)) || (o.kind === "WINDOW" && !hangs(i.type) && i.height <= 1000)) return false;
    const f = footprint(i);
    return f.x < z.x + z.w && z.x < f.x + f.w && f.y < z.y + z.h && z.y < f.y + f.h;
  });
}

/** Where an opening fits in one of these parts of a wall: clear of other openings, and of furniture when it can be. */
export function openingSpot(data: DesignData, o: { id: string; room: DesignRoom; wall: Wall; kind: OpeningKind; width: number }, spans: Span[]): DesignOpening | null {
  const line = wallLine(o.room, o.wall), taken = data.openings.flatMap((x) => { const r = data.rooms.find((q) => q.id === x.roomId); return r ? [openingLine(x, r)] : []; });
  let fallback: DesignOpening | null = null;
  for (const s of spans) {
    const run = s.to - s.from - o.width;
    if (run < 0) continue;
    const edge = Math.min(100, run / 2), stops: number[] = [];
    for (let v = edge; v <= run - edge; v += 100) stops.push(v);
    stops.push(run - edge);
    // Doors sit near a corner; windows in the middle.
    if (o.kind === "WINDOW") stops.sort((a, b) => Math.abs(a - run / 2) - Math.abs(b - run / 2));
    for (const v of stops) {
      const c: DesignOpening = { id: o.id, roomId: o.room.id, kind: o.kind, wall: o.wall, offset: Math.round(s.from + v - line.from), width: o.width };
      const l = openingLine(c, o.room);
      if (taken.some((t) => sharedLength(l, t) > -50 && t.across === l.across && Math.abs(t.at - l.at) <= 1)) continue;
      if (!itemsInTheWay(data, c).length) return c;
      fallback ??= c;
    }
  }
  return fallback;
}
