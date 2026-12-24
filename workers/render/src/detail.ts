/**
 * What a photo has and a plan does not: how each piece is made (its fronts, its sink, its doors), and small decoration.
 * Everything that is decided about looks is decided here; detail.py only makes the shapes. Decoration never stands for
 * something in the design: it stays away from doors, windows and furniture, and the picture says that it was added.
 */
import { footprint, openingLine, sharedLength, wallLine, WALLS, type DesignData, type DesignItem, type DesignRoom, type Rotation, type Wall } from "@pi/domain/design";
import { atWall, fitOf, loftHeight, wallCabinets, WALL_CABINET, windowsBehind } from "@pi/domain/design-modules";
import type { TimeOfDay } from "@pi/domain/design-lights";
import { ownColours, paletteFor } from "@pi/domain/design-style";
import type { Sheet } from "@pi/design-3d/scene";
import { ceilingOf } from "@pi/design-3d/walls";

const M = 0.001;
/** A piece of decoration in the axes of what it stands on or hangs on: x to the right, y towards the back, z up. */
export type Decor = { kind: string; x: number; y: number; z: number } & Record<string, unknown>;
export type WallDecor = { kind: string; x: number; z: number; up: number; turn: number } & Record<string, unknown>;
const turnOf = (r: Rotation) => (r === 0 ? 0 : (-r * Math.PI) / 180);
const FACING: Record<Wall, Rotation> = { N: 0, E: 90, S: 180, W: 270 };
const GRAIN = /\b(walnut|teak|oak|ash|wenge|cherry|maple|wood(en)?|veneer)\b/i;

/** How to make one item, or null when the plain shapes of the 3D view are all we know. */
export function detailOf(data: DesignData, i: DesignItem, n: number, time: TimeOfDay): Record<string, unknown> | null {
  const p = paletteFor(data.style), own = ownColours(i), size = { type: i.type, w: i.width * M, d: i.depth * M, h: i.height * M, n };
  const look = { wood: own.wood ?? p.wood, cloth: own.cloth ?? p.fabric, stone: p.stone, accent: p.wood, own: own.wood !== null, grain: GRAIN.test(i.finish ?? "") };
  if (i.type !== "KITCHEN_COUNTER" && i.type !== "WARDROBE") return { ...size, ...look };
  // A kitchen or wardrobe that is already there: we do not know its inside.
  const fit = fitOf(data, i);
  if (!fit) return null;
  const modules = fit.modules.map((m) => ({ type: m.type, width: m.width * M }));
  if (i.type === "WARDROBE") return { ...size, ...look, modules, sliding: fit.front === "SLIDING", loft: fit.above ? loftHeight(i, data.rooms.find((r) => r.id === i.roomId)) * M : 0 };
  return { ...size, ...look, modules, ceiling: ceilingOf(data.rooms.find((r) => r.id === i.roomId)!) * M, cabinets: wallCabinets(data, i, fit).map((c) => ({ from: c.from * M, to: c.to * M })), cab: { from: WALL_CABINET.from * M, height: WALL_CABINET.height * M, depth: WALL_CABINET.depth * M }, line: time === "DAY" ? 3 : 14 };
}

/** The doors and windows in the wall behind an item, between two places along it. */
const clearWall = (data: DesignData, room: DesignRoom, wall: Wall, from: number, to: number) => {
  const line = { ...wallLine(room, wall), from, to };
  return data.openings.every((o) => { const r = data.rooms.find((x) => x.id === o.roomId); return !r || sharedLength(openingLine(o, r), line) <= 0; });
};
const BEHIND: Record<Rotation, Wall> = { 0: "N", 90: "E", 180: "S", 270: "W" };

/** What stands on an item. */
export function onItem(data: DesignData, i: DesignItem, n: number, time: TimeOfDay): Decor[] {
  const w = i.width * M, d = i.depth * M, h = i.height * M;
  switch (i.type) {
    case "COFFEE_TABLE": return w < 0.7 ? [] : [{ kind: "books", x: -w * 0.2, y: 0, z: h }, { kind: "small-plant", x: w * 0.24, y: d * 0.08, z: h, h: 0.24, n }];
    case "DINING_TABLE": return [{ kind: "fruit", x: 0, y: 0, z: h }];
    case "TV_UNIT": case "STORAGE": return w < 1 ? [] : [{ kind: "vase", x: -w / 2 + 0.17, y: 0.03, z: h, h: 0.3, n }, { kind: "books", x: w / 2 - 0.24, y: 0.02, z: h }];
    case "NIGHTSTAND": return [{ kind: "lamp", x: 0, y: 0.03, z: h, h: 0.46, on: time === "DAY" ? 0 : 14 }];
    case "KITCHEN_COUNTER": {
      // A board leans on the wall, not on a window.
      const fit = fitOf(data, i), out: Decor[] = [], glass = windowsBehind(data, i);
      if (!fit) return out;
      let x = -w / 2, free = 0;
      for (const m of fit.modules) {
        const c = x + (m.width * M) / 2;
        if (m.type === "HOB") out.push({ kind: "cookpot", x: c - 0.15, y: d * 0.18, z: h + 0.043 });
        else if (m.type !== "SINK" && !(free === 0 && glass.some((g) => g.from < (x + w / 2) / M + m.width && g.to > (x + w / 2) / M)) && m.width >= 380 && free < 2) out.push(free++ ? { kind: "kettle", x: c, y: 0.08, z: h } : { kind: "board", x: c - 0.12, y: d / 2 - 0.02, z: h });
        x += m.width * M;
      }
      return out;
    }
    default: return [];
  }
}
/** Where an item is along the wall behind it. */
function along(i: DesignItem): [number, number] {
  const f = footprint(i);
  return i.rotation === 0 || i.rotation === 180 ? [f.x, f.x + f.w] : [f.y, f.y + f.h];
}

const wallOf = (s: Sheet): Wall => (s.n[2] > 0 ? "N" : s.n[2] < 0 ? "S" : s.n[0] < 0 ? "E" : "W");
/** The surface you can hang something on: a little into the room, because walls are drawn around the line on the plan. */
function faceOf(sheets: readonly Sheet[], room: DesignRoom, wall: Wall): number {
  const s = sheets.find((x) => x.roomId === room.id && x.part === "walls" && wallOf(x) === wall), at = wallLine(room, wall).at * M;
  return s ? s.at[wall === "N" || wall === "S" ? 2 : 0] : at;
}
const SOFT = new Set<DesignRoom["type"]>(["LIVING", "BEDROOM", "STUDY", "DINING"] as DesignRoom["type"][]);

/** What hangs on the walls of the rooms in view: curtains, skirting, pictures and mirrors. */
export function onWalls(data: DesignData, rooms: readonly DesignRoom[], sheets: readonly Sheet[]): WallDecor[] {
  const out: WallDecor[] = [], wood = paletteFor(data.style).wood;
  let n = 0;
  for (const room of rooms) {
    const hang = (wall: Wall, mid: number, up: number) => {
      const l = wallLine(room, wall), face = faceOf(sheets, room, wall);
      return { x: l.across === "x" ? mid * M : face, z: l.across === "x" ? face : mid * M, up, turn: turnOf(FACING[wall]) };
    };
    for (const i of data.items) if (i.roomId === room.id && i.type === "BASIN" && atWall(data, i) && clearWall(data, room, BEHIND[i.rotation], ...along(i))) {
      const [from, to] = along(i);
      out.push({ kind: "mirror", ...hang(BEHIND[i.rotation], (from + to) / 2, Math.max(1.5, i.height * M + 0.65)), w: Math.min(0.7, i.width * M) });
    }
    if (!SOFT.has(room.type) && room.type !== "PASSAGE") continue;
    // Skirting follows the wall pieces, so it stops at doors.
    for (const s of sheets) if (s.roomId === room.id && s.part === "walls" && s.at[1] < 0.01) {
      const wall = wallOf(s);
      out.push({ kind: "skirting", x: s.at[0] + (s.u[0] * s.w) / 2, z: s.at[2] + (s.u[2] * s.w) / 2, up: 0, turn: turnOf(FACING[wall]), w: s.w });
    }
    if (!SOFT.has(room.type)) continue;
    const here = data.items.filter((i) => i.roomId === room.id), top = Math.min(2320, ceilingOf(room) - 80);
    for (const wall of WALLS) {
      const l = wallLine(room, wall);
      const near = (from: number, to: number, deep: number) => here.some((i) => { const f = footprint(i), a = l.across === "x" ? [f.x, f.x + f.w] : [f.y, f.y + f.h], b = l.across === "x" ? [f.y, f.y + f.h] : [f.x, f.x + f.w]; return i.height > 1000 && a[0]! < to && a[1]! > from && Math.min(Math.abs(b[0]! - l.at), Math.abs(b[1]! - l.at)) < deep; });
      for (const o of data.openings) {
        const r = data.rooms.find((x) => x.id === o.roomId), ol = r && openingLine(o, r);
        if (!ol || o.kind !== "WINDOW" || sharedLength(ol, l) < 1) continue;
        // A curtain needs its own space beside the window, and nothing tall standing against it.
        if (ol.from - l.from < 380 || l.to - ol.to < 380 || near(ol.from - 380, ol.from + 60, 180) || near(ol.to - 60, ol.to + 380, 180)) continue;
        out.push({ kind: "curtain", ...hang(wall, (ol.from + ol.to) / 2, 0), w: (ol.to - ol.from) * M, h: top * M });
      }
    }
    for (const i of here) {
      if (!/^(SOFA|BED_)/.test(i.type)) continue;
      const wall = BEHIND[i.rotation], [from, to] = along(i), mid = (from + to) / 2, l = wallLine(room, wall), f = footprint(i);
      if (Math.min(...(l.across === "x" ? [f.y, f.y + f.h] : [f.x, f.x + f.w]).map((v) => Math.abs(v - l.at))) > 450) continue;
      if (!clearWall(data, room, wall, mid - 700, mid + 700) || here.some((o) => o !== i && o.height > 1200 && footprint(o).x < footprint(i).x + footprint(i).w && footprint(o).x + footprint(o).w > footprint(i).x && footprint(o).y < footprint(i).y + footprint(i).h && footprint(o).y + footprint(o).h > footprint(i).y)) continue;
      for (const side of [-1, 1]) {
        out.push({ kind: "art", ...hang(wall, mid + side * 330, i.type === "SOFA" ? 1.52 : 1.45), w: 0.54, h: 0.74, n: n++, wood });
      }
    }
  }
  return out;
}
