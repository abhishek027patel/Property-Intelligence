/**
 * A design as numbers to draw (SSOT 137.4), in metres: plan x is 3D x, plan y is 3D z, up is y. No React and no three.js,
 * so where things are can be tested. Worked out from the saved design each time and never stored.
 */
import type { ShownProduct } from "@pi/domain/catalog";
import { compassSide, footprint, hangingHeight, wallLine, WALLS, type DesignData, type LightPoint, type Wall } from "@pi/domain/design";
import { lightsIn, type TimeOfDay } from "@pi/domain/design-lights";
import { fullFinish, surfaceOf } from "@pi/domain/design-surfaces";
import { ownColours, paletteFor } from "@pi/domain/design-style";
import { furnitureOf, shade, type Part } from "./furniture.ts";
import { lampColour, roomLight, type RoomLight } from "./glow.ts";
import type { FullFinish } from "./patterns.ts";
import { ceilingOf, homeWalls, standIn, WALL_MM, wallRect } from "./walls.ts";

export type Point = { x: number; y: number; z: number };
export type Block = Part;
/** The side of the home a wall is on when it faces outside; null between two rooms. */
export type Face = Wall | null;
/**
 * What covers a floor, a stretch of wall or a ceiling, seen from inside the room. `at` is a corner, `u` and `v` run along
 * its sides and `n` faces the room. Patterns are laid out from the plan's corner, so they run on past a door.
 */
export type Sheet = { roomId: string; part: "floor" | "walls" | "ceiling"; at: Triple; u: Triple; v: Triple; n: Triple; w: number; h: number; finish: FullFinish };
export type Triple = [number, number, number];
/** version changes with the file. */
export type ItemModel = { productId: string; version: string; tint: { part: string; colour: string } | null };
/** What 3D needs to know about the catalogue products a design uses. */
export type SceneProduct = Pick<ShownProduct, "id" | "variants" | "model" | "width" | "depth" | "height">;
export type SceneItem = { id: string; roomId: string; name: string; /** Middle of the item on the floor, and its turn around y in radians. */ x: number; z: number; /** How high it hangs; 0 on the floor. */ up: number; turn: number; blocks: Block[]; /** The product's own 3D file, when it has one; the blocks stand in until it is here. */ model: ItemModel | null; /** Changes when the item must be drawn again. */ key: string };
export type SceneRoom = { id: string; name: string; floor: Block; ceiling: Block | null; stand: Point; look: Point };
export type Scene = {
  rooms: SceneRoom[];
  walls: { face: Face; block: Block }[];
  /** Frames, glass and front doors, cut into the walls. */
  openings: { face: Face; block: Block }[];
  items: SceneItem[];
  sheets: Sheet[];
  /** What the lights look like, and how they fall in each room. */
  fixtures: Block[];
  glow: Record<string, RoomLight>;
  /** Where each room is, for darker corners. */
  boxes: Record<string, { x: number; z: number; w: number; d: number; height: number }>;
  /** The side of the plan the evening sun is on: west when north is known, otherwise the left. */
  west: Wall;
  bounds: { x: number; z: number; width: number; depth: number; height: number };
};

const M = 0.001;
const metres = (p: Part): Block => ({ ...p, x: p.x * M, y: p.y * M, z: p.z * M, w: p.w * M, h: p.h * M, d: p.d * M });
const WALL_COLOUR = "#DEDFE1", FRAME = "#5B6168";

/** Rooms that nobody has joined up are not a home yet: 3D would invent one (SSOT 137.6). */
export const hasHome = (data: DesignData) => data.rooms.length > 0 && data.layout !== "SIDE_BY_SIDE";

/** A light as it hangs or stands in the room. */
function fixture(l: LightPoint, r: DesignData["rooms"][number], top: number): Block[] {
  const lamp = "#" + lampColour(l.kelvin).map((c) => Math.round(Math.min(1, 0.45 + 0.6 * c) * 255).toString(16).padStart(2, "0")).join(""), dark = "#3A3D42";
  const part = (shape: Part["shape"], x: number, y0: number, y1: number, z: number, w: number, d: number, colour: string, surface: Part["surface"]): Block => metres({ shape, x, y: (y0 + y1) / 2, z, w, h: y1 - y0, d, colour, surface });
  const { x, y: z, heightMm: h } = l;
  switch (l.fixture) {
    case "DOWNLIGHT": return [part("tube", x, h - 14, h - 5, z, 120, 120, "#F4F4F2", "matte"), part("tube", x, h - 18, h - 12, z, 84, 84, lamp, "glow")];
    case "PENDANT": return [part("tube", x, h + 120, top, z, 8, 8, dark, "matte"), part("tube", x, h - 60, h + 120, z, 90, 90, dark, "matte"), part("ball", x, h - 200, h - 20, z, 260, 260, lamp, "glow")];
    case "WALL": return [part("box", x, h - 110, h + 110, z, 90, 90, dark, "matte"), part("box", x, h - 118, h - 110, z, 76, 76, lamp, "glow"), part("box", x, h + 110, h + 118, z, 76, 76, lamp, "glow")];
    case "FLOOR_LAMP": return [part("tube", x, 0, 22, z, 280, 280, dark, "matte"), part("tube", x, 22, h - 260, z, 22, 22, dark, "matte"), part("tube", x, h - 260, h, z, 340, 340, lamp, "glow")];
    case "STRIP": return [part("box", r.x + r.width / 2, h, h + 18, r.y + 75, r.width - 150, 18, lamp, "glow"), part("box", r.x + r.width / 2, h, h + 18, r.y + r.depth - 75, r.width - 150, 18, lamp, "glow"), part("box", r.x + 75, h, h + 18, r.y + r.depth / 2, 18, r.depth - 150, lamp, "glow"), part("box", r.x + r.width - 75, h, h + 18, r.y + r.depth / 2, 18, r.depth - 150, lamp, "glow")];
  }
}

/** The sky, the sun and how much the lamps count, for a time of day. Colours are for drawing only. */
export const TIME_LOOK: Record<TimeOfDay, { sun: string; power: number; /** Height of the sun above the horizon, in degrees. */ height: number; sky: [string, string]; around: number; fill: string; fillPower: number; lamps: number }> = {
  DAY: { sun: "#FFF3E2", power: 2.9, height: 52, sky: ["#DCE8EE", "#8FB6D6"], around: 0.5, fill: "#FFFFFF", fillPower: 1.05, lamps: 0 },
  EVENING: { sun: "#FFB470", power: 2.6, height: 13, sky: ["#F0B48C", "#5E7499"], around: 0.16, fill: "#C9CCE0", fillPower: 0.3, lamps: 0.4 },
  NIGHT: { sun: "#93A9D6", power: 0.14, height: 40, sky: ["#1A2436", "#070B14"], around: 0.035, fill: "#8FA3CC", fillPower: 0.08, lamps: 0.46 },
};

/** openId: a wardrobe shown with its doors open. */
export function homeScene(data: DesignData, openId: string | null = null, products: readonly SceneProduct[] = []): Scene {
  const p = paletteFor(data.style), { walls, openings } = homeWalls(data);
  const slab = (x: number, z: number, w: number, d: number, y0: number, y1: number, colour: string, surface: Part["surface"] = "matte"): Block =>
    metres({ shape: "box", x: x + w / 2, y: (y0 + y1) / 2, z: z + d / 2, w, h: y1 - y0, d, colour, surface });
  const faceOf = (w: { across: "x" | "y"; side: -1 | 0 | 1 }): Face => (w.side === 0 ? null : w.across === "x" ? (w.side < 0 ? "N" : "S") : w.side < 0 ? "W" : "E");

  const rooms = data.rooms.map((r): SceneRoom => {
    const s = standIn(data, r), top = ceilingOf(r);
    return {
      id: r.id, name: r.name,
      floor: slab(r.x, r.y, r.width, r.depth, -100, -5, "#8C8F93"),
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
    const product = i.product && products.find((x) => x.id === i.product!.id), n = product ? Math.max(0, product.variants.findIndex((v) => v.id === i.product!.variantId)) : 0;
    const made = product?.variants[n]?.colour, colours = made ? { wood: made, cloth: made } : ownColours(i);
    // The first colour is the model as it was made; the others are laid over the part that takes them.
    const model: ItemModel | null = product?.model && product.width === i.width && product.depth === i.depth && product.height === i.height ? { productId: product.id, version: product.model.version, tint: n && product.model.colourPart ? { part: product.model.colourPart, colour: product.variants[n]!.colour } : null } : null;
    const f = footprint(i), looks = furnitureOf(data, i, p, colours, i.id === openId);
    const blocks = [...looks.body, ...looks.above].map(metres);
    return { id: i.id, roomId: i.roomId, name: i.name, x: (f.x + f.w / 2) * M, z: (f.y + f.h / 2) * M, up: hangingHeight(data, i) * M, turn: i.rotation === 0 ? 0 : (-i.rotation * Math.PI) / 180, blocks, model, key: JSON.stringify([blocks, model, hangingHeight(data, i)]) };
  });

  /* Coverings: floors, ceilings, and each room's side of every wall piece, cut where the wall is. */
  const m = (x: number, y: number, z: number): Triple => [x * M, y * M, z * M];
  const white = fullFinish({ finishId: "paint", colours: ["#F4F4F2"] });
  const sheets = data.rooms.flatMap((r): Sheet[] => {
    const floor = fullFinish(surfaceOf(r, "floor", p).finish), cover = fullFinish(surfaceOf(r, "walls", p).finish), top = ceilingOf(r);
    const flat = (part: "floor" | "ceiling", y: number, finish: FullFinish): Sheet => ({ roomId: r.id, part, at: m(r.x, y, r.y), u: [1, 0, 0], v: [0, 0, 1], n: [0, part === "floor" ? 1 : -1, 0], w: r.width * M, h: r.depth * M, finish });
    const sides = WALLS.flatMap((wall) => {
      const l = wallLine(r, wall), into = wall === "N" || wall === "W" ? 1 : -1;
      return walls.flatMap((w): Sheet[] => {
        const from = Math.max(l.from, w.from), to = Math.min(l.to, w.to), up = Math.min(w.y1, top);
        if (w.across !== l.across || Math.abs(w.at - l.at) > 1 || to - from < 1 || up - w.y0 < 1) return [];
        const face = l.at + into * ((w.side ? 0 : WALL_MM.inner / 2) + 4);
        return [{ roomId: r.id, part: "walls", at: l.across === "x" ? m(from, w.y0, face) : m(face, w.y0, from), u: l.across === "x" ? [1, 0, 0] : [0, 0, 1], v: [0, 1, 0], n: l.across === "x" ? [0, 0, into] : [into, 0, 0], w: (to - from) * M, h: (up - w.y0) * M, finish: cover }];
      });
    });
    return [flat("floor", 0, floor), ...(r.type === "BALCONY" ? [] : [flat("ceiling", top - 4, white)]), ...sides];
  });
  const boxes = Object.fromEntries(data.rooms.map((r) => [r.id, { x: r.x * M, z: r.y * M, w: r.width * M, d: r.depth * M, height: ceilingOf(r) * M }]));

  const x0 = Math.min(...data.rooms.map((r) => r.x)), y0 = Math.min(...data.rooms.map((r) => r.y));
  const width = Math.max(...data.rooms.map((r) => r.x + r.width)) - x0, depth = Math.max(...data.rooms.map((r) => r.y + r.depth)) - y0;
  return {
    rooms, items, openings: frames, sheets, boxes,
    fixtures: (data.lights ?? []).flatMap((l) => { const r = data.rooms.find((x) => x.id === l.roomId); return r ? fixture(l, r, ceilingOf(r)) : []; }),
    glow: Object.fromEntries(data.rooms.map((r) => [r.id, roomLight(lightsIn(data, r), boxes[r.id]!)])),
    west: data.north ? compassSide("W", data.north) : "W",
    walls: walls.map((w) => { const q = wallRect(w); return { face: faceOf(w), block: slab(q.x, q.y, q.w, q.h, w.y0, w.y1, WALL_COLOUR) }; }),
    bounds: { x: (x0 + width / 2) * M, z: (y0 + depth / 2) * M, width: width * M, depth: depth * M, height: Math.max(...data.rooms.map(ceilingOf)) * M },
  };
}
