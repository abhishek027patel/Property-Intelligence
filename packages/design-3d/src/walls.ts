/**
 * From a plan to a home you can stand in (SSOT 137.4): walls with holes for doors and windows, and where to stand in a
 * room. Pure geometry in mm, from the same saved design as the plan, so 3D never shows something the plan does not
 * have.
 */
import { footprint, openingLine, sharedLength, wallLine, WALLS, type DesignData, type DesignRoom, type OpeningKind } from "@pi/domain/design";

/** Wall thickness (a half brick and a whole one), for looks only: a design does not record it. Rooms are measured inside, so outer walls are drawn outwards. */
export const WALL_MM = { inner: 115, outer: 230 } as const;
/** Used when a room's height was not measured. */
export const DEFAULT_CEILING = 2900;
/** Usual heights, because a design does not record them: door and window heads, sills (higher in a bathroom), and a balcony's wall. */
const HEAD = 2100, SILL = 900, HIGH_SILL = 1300, PARAPET = 1050;

/** Which side of the wall is outside: -1 the smaller coordinate (top, left), 1 the larger, 0 rooms on both sides. */
export type WallSide = -1 | 0 | 1;
type Piece = { across: "x" | "y"; at: number; from: number; to: number; y0: number; y1: number; side: WallSide };
export type WallPiece = Piece;
export type OpeningPiece = Piece & { id: string; kind: OpeningKind };

export const ceilingOf = (r: Pick<DesignRoom, "ceilingHeight">) => r.ceilingHeight ?? DEFAULT_CEILING;

/** Every wall once, cut around doors and windows; a wall two rooms share is one wall. */
export function homeWalls(data: DesignData): { walls: WallPiece[]; openings: OpeningPiece[] } {
  const spans = data.rooms.flatMap((r) => WALLS.map((w) => ({ ...wallLine(r, w), room: r, side: (w === "N" || w === "W" ? -1 : 1) as WallSide })));
  const cuts = data.openings.flatMap((o) => { const room = data.rooms.find((r) => r.id === o.roomId); return room ? [{ ...openingLine(o, room), o, room }] : []; });
  const walls: WallPiece[] = [], openings: OpeningPiece[] = [];
  const covers = (x: { from: number; to: number }, a: number, b: number) => x.from <= a + 1 && x.to >= b - 1;

  for (const across of ["x", "y"] as const) {
    // Lines within a millimetre are one wall.
    const lines: number[] = [];
    for (const at of spans.filter((s) => s.across === across).map((s) => s.at).sort((a, b) => a - b)) if (!lines.length || at - lines.at(-1)! > 1) lines.push(at);
    for (const at of lines) {
      const on = <T extends { across: "x" | "y"; at: number }>(x: T) => x.across === across && x.at - at >= -0.5 && x.at - at <= 1;
      const here = spans.filter(on), holes = cuts.filter(on);
      const marks = [...new Set([...here, ...holes].flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b);
      const line: WallPiece[] = [];
      const put = (from: number, to: number, y0: number, y1: number, side: WallSide) => {
        if (y1 - y0 < 1) return;
        const last = line.find((p) => p.to === from && p.y0 === y0 && p.y1 === y1 && p.side === side);
        if (last) last.to = to;
        else line.push({ across, at, from, to, y0, y1, side });
      };
      marks.slice(1).forEach((to, i) => {
        const from = marks[i]!, rooms = here.filter((s) => covers(s, from, to));
        if (to - from < 1 || !rooms.length) return;
        const side = rooms.every((s) => s.side === rooms[0]!.side) ? rooms[0]!.side : 0;
        const hole = holes.find((h) => covers(h, from, to)), open = side !== 0 && !hole && rooms.every((s) => s.room.type === "BALCONY");
        const top = open ? PARAPET : Math.max(...rooms.map((s) => ceilingOf(s.room)));
        if (!hole) return put(from, to, 0, top, side);
        const y0 = hole.o.kind !== "WINDOW" ? 0 : hole.room.type === "BATHROOM" ? HIGH_SILL : SILL, y1 = Math.min(HEAD, top);
        put(from, to, 0, y0, side);
        put(from, to, y1, top, side);
        const seen = openings.find((p) => p.id === hole.o.id);
        if (seen) seen.to = Math.max(seen.to, to);
        else openings.push({ across, at, from, to, y0, y1, side, id: hole.o.id, kind: hole.o.kind });
      });
      // Outer walls meet at the corners: carry them on by their own thickness where nothing else is.
      for (const p of line) {
        if (!p.side) continue;
        const t = WALL_MM.outer, out = p.side < 0 ? at - t : at;
        const free = (a: number) => !here.some((s) => covers(s, a + t / 2 - 1, a + t / 2 + 1)) && !data.rooms.some((r) => {
          const [x, y] = across === "x" ? [a, out] : [out, a];
          return x < r.x + r.width - 1 && r.x + 1 < x + t && y < r.y + r.depth - 1 && r.y + 1 < y + t;
        });
        if (free(p.to)) p.to += t;
        if (free(p.from - t)) p.from -= t;
      }
      walls.push(...line);
    }
  }
  return { walls, openings };
}

/** The floor area of a wall piece on the plan. */
export function wallRect(p: Piece): { x: number; y: number; w: number; h: number } {
  const t = p.side ? WALL_MM.outer : WALL_MM.inner, near = p.side < 0 ? p.at - t : p.side > 0 ? p.at : p.at - t / 2;
  return p.across === "x" ? { x: p.from, y: near, w: p.to - p.from, h: t } : { x: near, y: p.from, w: t, h: p.to - p.from };
}

/** Where to stand in a room and what to look at: the clearest corner, facing the far one, eyes at 1.55 m. */
export function standIn(data: DesignData, room: DesignRoom): { x: number; y: number; z: number; look: { x: number; y: number; z: number } } {
  const inset = Math.min(350, room.width / 4, room.depth / 4), mid = { x: room.x + room.width / 2, y: room.y + room.depth / 2 };
  const things = data.items.filter((i) => i.roomId === room.id && i.height > 100).map((i) => ({ f: footprint(i), tall: i.height > 1200 }));
  const doors = data.openings.flatMap((o) => { const r = data.rooms.find((x) => x.id === o.roomId); const l = r && openingLine(o, r); return l && o.kind !== "WINDOW" && WALLS.some((w) => sharedLength(l, wallLine(room, w)) > 1) ? [l.across === "x" ? { x: (l.from + l.to) / 2, y: l.at } : { x: l.at, y: (l.from + l.to) / 2 }] : []; });
  const clear = (x: number, y: number) => Math.min(4000, ...things.map(({ f, tall }) => Math.hypot(Math.max(f.x - x, 0, x - f.x - f.w), Math.max(f.y - y, 0, y - f.y - f.h)) * (tall ? 0.7 : 1)));
  const spots = [room.x + inset, room.x + room.width - inset].flatMap((x) => [room.y + inset, room.y + room.depth - inset].map((y) => {
    const away = clear(x, y);
    // People come in through a door, so a corner near one feels right when it is as clear as the others.
    const door = Math.min(4000, ...doors.map((d) => Math.hypot(d.x - x, d.y - y)));
    return { x, y, away, score: away - door * 0.1 };
  }));
  const best = spots.sort((a, b) => b.score - a.score)[0]!;
  // Furniture in every corner, as in a full kitchen: stand on open floor, as far as possible from what there is to see.
  if (best.away < 200 && things.length) {
    const n = 12, floor = Array.from({ length: (n + 1) ** 2 }, (_, k) => ({ x: room.x + inset + ((room.width - 2 * inset) * (k % (n + 1))) / n, y: room.y + inset + ((room.depth - 2 * inset) * Math.floor(k / (n + 1))) / n }));
    const all = things.reduce((v, { f }) => v + f.w * f.h, 0), see = { x: things.reduce((v, { f }) => v + (f.x + f.w / 2) * f.w * f.h, 0) / all, y: things.reduce((v, { f }) => v + (f.y + f.h / 2) * f.w * f.h, 0) / all };
    const open = floor.map((p) => ({ ...p, away: clear(p.x, p.y) })).filter((p) => p.away >= 200).map((p) => ({ ...p, score: Math.hypot(p.x - see.x, p.y - see.y) + Math.min(p.away, 400) })).sort((a, b) => b.score - a.score)[0];
    if (open) return { x: open.x, y: open.y, z: Math.min(1550, ceilingOf(room) - 300), look: { x: see.x, y: see.y, z: 1100 } };
  }
  return { x: best.x, y: best.y, z: Math.min(1550, ceilingOf(room) - 300), look: { x: mid.x + (mid.x - best.x) * 0.4, y: mid.y + (mid.y - best.y) * 0.4, z: 1200 } };
}
