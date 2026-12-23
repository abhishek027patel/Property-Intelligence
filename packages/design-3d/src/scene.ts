/**
 * A design as numbers to draw (SSOT 137.4), in metres: plan x is 3D x, plan y is 3D z, up is y. No React and no three.js,
 * so where things are can be tested. Worked out from the saved design each time and never stored.
 */
import { footprint, type DesignData, type Wall } from "@pi/domain/design";
import { finishColour, paletteFor } from "@pi/domain/design-requests";
import { furnitureOf, shade, type Part } from "./furniture.ts";
import { ceilingOf, homeWalls, standIn, wallRect } from "./walls.ts";

export type Point = { x: number; y: number; z: number };
export type Block = Part;
/** The side of the home a wall is on when it faces outside; null between two rooms. */
export type Face = Wall | null;
export type SceneItem = { id: string; name: string; /** Middle of the item on the floor, and its turn around y in radians. */ x: number; z: number; turn: number; blocks: Block[]; /** Changes when the item must be drawn again. */ key: string };
export type SceneRoom = { id: string; name: string; floor: Block; ceiling: Block | null; stand: Point; look: Point };
export type Scene = {
  rooms: SceneRoom[];
  walls: { face: Face; block: Block }[];
  /** Frames, glass and front doors, cut into the walls. */
  openings: { face: Face; block: Block }[];
  items: SceneItem[];
  bounds: { x: number; z: number; width: number; depth: number; height: number };
};

const M = 0.001;
const metres = (p: Part): Block => ({ ...p, x: p.x * M, y: p.y * M, z: p.z * M, w: p.w * M, h: p.h * M, d: p.d * M });
const WET = ["BATHROOM", "KITCHEN", "UTILITY", "BALCONY"];
const WALL_COLOUR = "#DEDFE1", FRAME = "#5B6168";

/** Rooms that nobody has joined up are not a home yet: 3D would invent one (SSOT 137.6). */
export const hasHome = (data: DesignData) => data.rooms.length > 0 && data.layout !== "SIDE_BY_SIDE";

/** openId: a wardrobe shown with its doors open. */
export function homeScene(data: DesignData, openId: string | null = null): Scene {
  const p = paletteFor(data.style), { walls, openings } = homeWalls(data);
  const slab = (x: number, z: number, w: number, d: number, y0: number, y1: number, colour: string, surface: Part["surface"] = "matte"): Block =>
    metres({ shape: "box", x: x + w / 2, y: (y0 + y1) / 2, z: z + d / 2, w, h: y1 - y0, d, colour, surface });
  const faceOf = (w: { across: "x" | "y"; side: -1 | 0 | 1 }): Face => (w.side === 0 ? null : w.across === "x" ? (w.side < 0 ? "N" : "S") : w.side < 0 ? "W" : "E");

  const rooms = data.rooms.map((r): SceneRoom => {
    const s = standIn(data, r), top = ceilingOf(r), wet = WET.includes(r.type);
    return {
      id: r.id, name: r.name,
      floor: slab(r.x, r.y, r.width, r.depth, -100, 0, wet ? p.tile : p.floor, wet ? "gloss" : "matte"),
      ceiling: r.type === "BALCONY" ? null : slab(r.x, r.y, r.width, r.depth, top, top + 120, "#F6F6F7"),
      stand: { x: s.x * M, y: s.z * M, z: s.y * M }, look: { x: s.look.x * M, y: s.look.z * M, z: s.look.y * M },
    };
  });

  const frames = openings.flatMap((o) => {
    const face = faceOf(o), q = wallRect(o), thick = o.across === "x" ? q.h : q.w, bar = 55, deep = Math.min(thick, 130);
    /** Along the wall, up, and how deep, around the middle of the wall. */
    const piece = (from: number, to: number, y0: number, y1: number, d: number, colour: string, surface: Part["surface"] = "matte") => {
      const mid = (o.across === "x" ? q.y : q.x) + thick / 2 - d / 2;
      return { face, block: o.across === "x" ? slab(from, mid, to - from, d, y0, y1, colour, surface) : slab(mid, from, d, to - from, y0, y1, colour, surface) };
    };
    if (o.kind === "OPENING") return [];
    const window = o.kind === "WINDOW", out = [piece(o.from, o.from + bar, o.y0, o.y1, deep, FRAME), piece(o.to - bar, o.to, o.y0, o.y1, deep, FRAME), piece(o.from + bar, o.to - bar, o.y1 - bar, o.y1, deep, FRAME)];
    if (window) out.push(piece(o.from + bar, o.to - bar, o.y0, o.y0 + bar, deep, FRAME), piece((o.from + o.to) / 2 - 20, (o.from + o.to) / 2 + 20, o.y0 + bar, o.y1 - bar, 60, FRAME), piece(o.from + bar, o.to - bar, o.y0 + bar, o.y1 - bar, 10, "#CFE3EA", "glass"));
    // Doors between rooms stand open, so you can look through; the way out is closed.
    else if (face) out.push(piece(o.from + bar, o.to - bar, 0, o.y1 - bar, 45, shade(p.wood, -0.1)));
    return out;
  });

  const items = data.items.map((i): SceneItem => {
    const f = footprint(i), looks = furnitureOf(data, i, p, finishColour(i.finish), i.id === openId);
    const blocks = [...looks.body, ...looks.above].map(metres);
    return { id: i.id, name: i.name, x: (f.x + f.w / 2) * M, z: (f.y + f.h / 2) * M, turn: i.rotation === 0 ? 0 : (-i.rotation * Math.PI) / 180, blocks, key: JSON.stringify(blocks) };
  });

  const x0 = Math.min(...data.rooms.map((r) => r.x)), y0 = Math.min(...data.rooms.map((r) => r.y));
  const width = Math.max(...data.rooms.map((r) => r.x + r.width)) - x0, depth = Math.max(...data.rooms.map((r) => r.y + r.depth)) - y0;
  return {
    rooms, items, openings: frames,
    walls: walls.map((w) => { const q = wallRect(w); return { face: faceOf(w), block: slab(q.x, q.y, q.w, q.h, w.y0, w.y1, WALL_COLOUR) }; }),
    bounds: { x: (x0 + width / 2) * M, z: (y0 + depth / 2) * M, width: width * M, depth: depth * M, height: Math.max(...data.rooms.map(ceilingOf)) * M },
  };
}
