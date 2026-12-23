/**
 * Kitchens and wardrobes inside (SSOT 137.4: modular kitchen and custom wardrobe). An item says how big it is; its
 * fit-out says what is inside: cabinets, drawers, sink and hob for a kitchen run, bays for a wardrobe.
 *
 * - Every proposed wardrobe and kitchen counter has a fit-out. Until the customer changes it, it is worked out from the
 *   item and its room (sink under a window, hob away from it), so older designs have one too. Only changes are stored.
 * - Modules run from left to right as you stand in front, in whole millimetres, and always add up to the item's width.
 * - What the customer already owns has none: nobody knows what is inside.
 * - Plumbing, gas and wiring are not in a design, so sink and hob places are a suggestion to confirm on site.
 */
import { footprint, openingLine, wallLine, type DesignData, type DesignItem, type DesignRoom, type Fit, type FitModule, type ItemType, type ModuleType, type Rotation, type Wall } from "./design.ts";

export const MODULE_NAMES: Record<ModuleType, string> = {
  HANGING: "hanging space", LONG: "long hanging space", SHELVES: "shelves", INNER_DRAWERS: "drawers and hanging space",
  CUPBOARD: "cupboard", DRAWERS: "drawers", SINK: "sink", HOB: "hob", FILLER: "filler panel",
};
const WARDROBE_MODULES: readonly ModuleType[] = ["HANGING", "LONG", "SHELVES", "INNER_DRAWERS"];
const KITCHEN_MODULES: readonly ModuleType[] = ["CUPBOARD", "DRAWERS", "SINK", "HOB", "FILLER"];
export const modulesFor = (type: ItemType): readonly ModuleType[] => (type === "WARDROBE" ? WARDROBE_MODULES : type === "KITCHEN_COUNTER" ? KITCHEN_MODULES : []);
/** A product from the catalogue comes as it is made, so nothing is proposed for its inside. */
export const hasFit = (i: Pick<DesignItem, "type" | "status" | "product">) => !i.product && i.status === "PROPOSED" && modulesFor(i.type).length > 0;

const SERVICE = 600, CABINET = 600, SMALLEST = 300;
const total = (ms: readonly FitModule[]) => ms.reduce((s, m) => s + m.width, 0);
/** Loft above a wardrobe, and wall cabinets above a counter. */
export const LOFT = { least: 350, most: 600 } as const;
export const WALL_CABINET = { from: 1450, height: 700, depth: 350 } as const;

/* ---------- Wardrobes ---------- */

const BAYS: ModuleType[] = ["HANGING", "SHELVES", "INNER_DRAWERS", "LONG"];
/** Equal bays: hinged doors up to 900 mm a pair, sliding panels up to 1,200 mm and at least two. */
function wardrobe(width: number, front: Fit["front"], wanted: readonly ModuleType[] = BAYS): FitModule[] {
  const n = front === "SLIDING" ? Math.max(2, Math.ceil(width / 1200)) : Math.max(1, Math.ceil(width / 900));
  const w = Math.floor(width / n);
  return Array.from({ length: n }, (_, i) => ({ type: wanted[i % wanted.length]!, width: i === n - 1 ? width - w * (n - 1) : w }));
}
export const canSlide = (width: number) => width >= 1200;

/* ---------- Kitchen runs ---------- */

/** Fills a stretch with equal cabinets of at most 600 mm in steps of 50; what is left is a filler panel. */
function cabinets(length: number): FitModule[] {
  if (length <= 0) return [];
  if (length < SMALLEST) return [{ type: "FILLER", width: length }];
  const n = Math.ceil(length / CABINET), w = Math.max(SMALLEST, Math.floor(length / n / 50) * 50), count = Math.min(n, Math.floor(length / w)), rest = length - count * w;
  return [...Array.from({ length: count }, (): FitModule => ({ type: "CUPBOARD", width: w })), ...(rest > 0 ? [{ type: "FILLER" as const, width: rest }] : [])];
}
type RunOptions = { sink: boolean; hob: boolean; /** Along the run, from its left end. */ window?: { from: number; to: number } | null; fridge?: number | null };
/** One run: where sink and hob go, then cabinets around them; the cabinet beside the hob becomes drawers. */
function kitchenRun(width: number, o: RunOptions): FitModule[] {
  if (width < SERVICE) return cabinets(width);
  const both = o.sink && o.hob && width >= 2 * SERVICE;
  const stops: number[] = [];
  for (let s = 0; s <= width - SERVICE; s += 100) stops.push(s);
  if (stops.at(-1) !== width - SERVICE) stops.push(width - SERVICE);
  const fill = (parts: number[]) => parts.reduce((s, p) => s + (p > 0 && p < SMALLEST ? 300 : 0), 0);
  // Lower is better. Millimetres off the wish, so the wishes weigh against each other.
  const sinkCost = (s: number) => (o.window ? Math.abs(s + SERVICE / 2 - (o.window.from + o.window.to) / 2) : Math.abs(s - width * 0.15) * 0.3);
  const hobCost = (h: number) => {
    const end = Math.min(h, width - h - SERVICE), overWindow = o.window && h < o.window.to && o.window.from < h + SERVICE;
    return (end < 300 ? (300 - end) * 1.5 : 0) + (overWindow ? 1500 : 0) + (o.fridge != null && Math.abs(o.fridge - h - SERVICE / 2) < 900 ? 800 : 0) + Math.abs(h - width * 0.65) * 0.2;
  };
  let best: { cost: number; at: [number, ModuleType][] } | null = null;
  const consider = (cost: number, at: [number, ModuleType][]) => { if (!best || cost < best.cost) best = { cost, at }; };
  if (both) {
    for (const s of stops) for (const h of stops) {
      const gap = Math.max(h - s, s - h) - SERVICE;
      if (gap < 0) continue;
      const [a, b] = s < h ? [s, h] : [h, s];
      consider(sinkCost(s) + hobCost(h) + (gap < 600 ? (600 - gap) * 2 : 0) + fill([a, gap, width - b - SERVICE]), s < h ? [[s, "SINK"], [h, "HOB"]] : [[h, "HOB"], [s, "SINK"]]);
    }
  } else if (o.sink || o.hob) {
    const type: ModuleType = o.sink ? "SINK" : "HOB";
    for (const s of stops) consider((o.sink ? sinkCost(s) : hobCost(s)) + fill([s, width - s - SERVICE]), [[s, type]]);
  }
  const at = (best as { at: [number, ModuleType][] } | null)?.at ?? [];
  const out: FitModule[] = [];
  let x = 0;
  for (const [s, type] of at) {
    out.push(...cabinets(s - x), { type, width: SERVICE });
    x = s + SERVICE;
  }
  out.push(...cabinets(width - x));
  const hob = out.findIndex((m) => m.type === "HOB");
  const beside = hob < 0 ? out.findIndex((m) => m.type === "CUPBOARD") : [hob + 1, hob - 1].find((i) => out[i]?.type === "CUPBOARD") ?? -1;
  if (beside >= 0) out[beside] = { ...out[beside]!, type: "DRAWERS" };
  return out;
}

const BACK: Record<Rotation, Wall> = { 0: "N", 90: "E", 180: "S", 270: "W" };
/** The item's left end and the direction to its right end, on the plan, as you stand in front of it. */
function axis(i: DesignItem): { x: number; y: number; dx: number; dy: number } {
  const f = footprint(i);
  switch (i.rotation) {
    case 0: return { x: f.x, y: f.y, dx: 1, dy: 0 };
    case 90: return { x: f.x, y: f.y, dx: 0, dy: 1 };
    case 180: return { x: f.x + f.w, y: f.y, dx: -1, dy: 0 };
    default: return { x: f.x, y: f.y + f.h, dx: 0, dy: -1 };
  }
}
const along = (i: DesignItem, x: number, y: number) => { const a = axis(i); return (x - a.x) * a.dx + (y - a.y) * a.dy; };

/** The windows behind an item, as stretches along it from its left end. */
export function windowsBehind(data: DesignData, i: DesignItem): { from: number; to: number }[] {
  const room = data.rooms.find((r) => r.id === i.roomId);
  if (!room) return [];
  const wall = wallLine(room, BACK[i.rotation]), f = footprint(i);
  const touches = wall.across === "x" ? Math.min(Math.abs(f.y - wall.at), Math.abs(f.y + f.h - wall.at)) <= 100 : Math.min(Math.abs(f.x - wall.at), Math.abs(f.x + f.w - wall.at)) <= 100;
  if (!touches) return [];
  return data.openings.flatMap((o) => {
    const r = o.kind === "WINDOW" && data.rooms.find((x) => x.id === o.roomId), l = r && openingLine(o, r);
    if (!l || l.across !== wall.across || Math.abs(l.at - wall.at) > 1) return [];
    const [a, b] = [l.from, l.to].map((v) => (l.across === "x" ? along(i, v, f.y) : along(i, f.x, v)));
    const from = Math.max(0, Math.min(a!, b!)), to = Math.min(i.width, Math.max(a!, b!));
    return to > from ? [{ from, to }] : [];
  });
}

/** Whether an item stands with its back to a wall; an island does not. */
export function atWall(data: DesignData, i: DesignItem): boolean {
  const room = data.rooms.find((r) => r.id === i.roomId);
  if (!room) return false;
  const w = wallLine(room, BACK[i.rotation]), f = footprint(i);
  return (w.across === "x" ? Math.min(Math.abs(f.y - w.at), Math.abs(f.y + f.h - w.at)) : Math.min(Math.abs(f.x - w.at), Math.abs(f.x + f.w - w.at))) <= 100;
}

/** What is inside an item now: what the customer chose, or the platform's proposal. Null when it has no inside. */
export function fitOf(data: DesignData, i: DesignItem): Fit | null {
  if (!hasFit(i)) return null;
  if (i.fit) return i.fit;
  if (i.type === "WARDROBE") return { modules: wardrobe(i.width, "HINGED"), front: "HINGED", above: false };
  // One sink and one hob in a kitchen: on the two longest runs, or both on one.
  const runs = data.items.filter((x) => x.roomId === i.roomId && x.type === "KITCHEN_COUNTER" && x.status === "PROPOSED").sort((a, b) => Number(atWall(data, b)) - Number(atWall(data, a)) || Number(windowsBehind(data, b).length > 0) - Number(windowsBehind(data, a).length > 0) || b.width - a.width || a.id.localeCompare(b.id));
  const have = (t: ModuleType) => runs.some((r) => r.fit?.modules.some((m) => m.type === t));
  const open = runs.filter((r) => !r.fit && r.width >= SERVICE);
  const sinkRun = have("SINK") ? null : open[0], hobRun = have("HOB") ? null : open.find((r) => r !== sinkRun && r.width >= 900 && atWall(data, r)) ?? open[0];
  const fridge = data.items.find((x) => x.roomId === i.roomId && x.type === "FRIDGE"), ff = fridge && footprint(fridge);
  return { modules: kitchenRun(i.width, { sink: sinkRun?.id === i.id, hob: hobRun?.id === i.id, window: windowsBehind(data, i)[0] ?? null, fridge: ff ? along(i, ff.x + ff.w / 2, ff.y + ff.h / 2) : null }), front: "HINGED", above: false };
}

/** The same choices for a new width: services keep their size and order, the rest is worked out again. */
export function refit(fit: Fit, type: ItemType, width: number): Fit {
  if (total(fit.modules) === width) return fit;
  if (type === "WARDROBE") {
    const front = fit.front === "SLIDING" && !canSlide(width) ? "HINGED" : fit.front;
    return { ...fit, front, modules: wardrobe(width, front, fit.modules.map((m) => m.type)) };
  }
  const services = fit.modules.filter((m) => m.type === "SINK" || m.type === "HOB");
  if (services.length * SERVICE > width) return { ...fit, modules: cabinets(width) };
  // Keep each service where it was in proportion, then fill around them.
  const was = total(fit.modules), rest = width - services.length * SERVICE;
  let x = 0, used = 0;
  const out: FitModule[] = [];
  for (const m of fit.modules) {
    if (m.type === "SINK" || m.type === "HOB") {
      const before = Math.min(rest - used, Math.round(((x / Math.max(1, was - services.length * SERVICE)) * rest) / 50) * 50 - used);
      out.push(...cabinets(Math.max(0, before)), { type: m.type, width: SERVICE });
      used += Math.max(0, before);
    } else x += m.width;
  }
  out.push(...cabinets(rest - used));
  const drawers = fit.modules.filter((m) => m.type === "DRAWERS").length;
  for (let i = out.length - 1, left = drawers; i >= 0 && left > 0; i--) if (out[i]!.type === "CUPBOARD") { out[i] = { ...out[i]!, type: "DRAWERS" }; left--; }
  return { ...fit, modules: out };
}

/** Puts one module at another place in its run: an end, or as near as it gets to a point along it. */
export function moveModule(fit: Fit, type: ModuleType, to: "left" | "right" | number): Fit | null {
  const it = fit.modules.find((m) => m.type === type), rest = fit.modules.filter((m) => m !== it);
  if (!it) return null;
  const at = (n: number) => total(rest.slice(0, n)) + it.width / 2, all = rest.map((_, n) => n).concat(rest.length);
  let n = to === "left" ? 0 : to === "right" ? rest.length : all.reduce((b, x) => (Math.abs(at(x) - to) < Math.abs(at(b) - to) ? x : b), 0);
  // A hob needs a hand's width of worktop at the end of the run.
  if (type === "HOB" && rest.length && n === 0) n = 1;
  if (type === "HOB" && rest.length > 1 && n === rest.length) n = rest.length - 1;
  return { ...fit, modules: [...rest.slice(0, n), it, ...rest.slice(n)] };
}

/** Changes one module into another: the kind there is most of goes first, so variety stays. Null when nothing can change. */
export function changeModule(fit: Fit, type: ItemType, to: ModuleType): { fit: Fit; at: number } | null {
  const from = fit.modules.map((m, n) => ({ m, n })).filter(({ m }) => m.type !== to && (type === "WARDROBE" || m.type === "CUPBOARD" || m.type === "DRAWERS"));
  const many = (t: ModuleType) => fit.modules.filter((m) => m.type === t).length;
  const pick = from.sort((a, b) => many(b.m.type) - many(a.m.type) || b.n - a.n)[0];
  return pick ? { fit: { ...fit, modules: fit.modules.map((m, n) => (n === pick.n ? { ...m, type: to } : m)) }, at: pick.n } : null;
}

/** Sliding or hinged doors; the bays are divided again because sliding panels are wider. */
export const withFront = (fit: Fit, width: number, front: Fit["front"]): Fit => ({ ...fit, front, modules: wardrobe(width, front, fit.modules.map((m) => m.type)) });

/** What is wrong with a fit-out, in plain words, or null. */
export function fitProblem(i: DesignItem, room: DesignRoom | undefined): string | null {
  if (!i.fit) return null;
  if (!hasFit(i)) return `${i.name} cannot have an inside in this design.`;
  const { modules, front, above } = i.fit;
  if (!modules.length || modules.length > 20) return `${i.name} needs between 1 and 20 modules inside.`;
  if (modules.some((m) => !modulesFor(i.type).includes(m.type) || !Number.isInteger(m.width) || m.width < 1)) return `${i.name} has a module that does not belong in it.`;
  if (total(modules) !== i.width) return `The modules in ${i.name} add up to ${total(modules)} mm, not its ${i.width} mm.`;
  if (modules.filter((m) => m.type === "SINK").length > 1 || modules.filter((m) => m.type === "HOB").length > 1) return `${i.name} can have one sink and one hob.`;
  if (front === "SLIDING" && (i.type !== "WARDROBE" || !canSlide(i.width))) return "Sliding doors need a wardrobe at least 1,200 mm wide.";
  if (above && i.type === "WARDROBE" && loftHeight(i, room) === 0) return `There is no space for a loft above ${i.name}: the ceiling of ${room?.name ?? "the room"} is ${room?.ceilingHeight} mm high.`;
  return null;
}
/** The loft's height: up to 600 mm, less under a low ceiling, 0 when there is no space. An unknown ceiling gets 600. */
export function loftHeight(i: Pick<DesignItem, "height">, room: Pick<DesignRoom, "ceilingHeight"> | undefined): number {
  if (!room || room.ceilingHeight === null) return LOFT.most;
  const free = room.ceilingHeight - i.height;
  return free < LOFT.least ? 0 : Math.min(LOFT.most, free);
}

/** Where wall cabinets go above a run: not over a window, nor over the hob, where the chimney hangs. */
export function wallCabinets(data: DesignData, i: DesignItem, fit: Fit): { from: number; to: number }[] {
  if (i.type !== "KITCHEN_COUNTER" || !fit.above || !atWall(data, i)) return [];
  let x = 0;
  const hob = fit.modules.flatMap((m) => { const from = x; x += m.width; return m.type === "HOB" ? [{ from, to: x }] : []; });
  let free = [{ from: 0, to: i.width }];
  for (const b of [...windowsBehind(data, i), ...hob]) free = free.flatMap((f) => (b.to <= f.from || b.from >= f.to ? [f] : [{ from: f.from, to: b.from }, { from: b.to, to: f.to }]));
  return free.filter((f) => f.to - f.from >= SMALLEST);
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The fit-out in words, for the parts list and for makers: "2 bays: hanging space, shelves. Hinged doors." */
export function fitText(data: DesignData, i: DesignItem): string | null {
  const fit = fitOf(data, i);
  if (!fit) return null;
  const sized = fit.modules.map((m) => `${MODULE_NAMES[m.type]} ${m.width.toLocaleString("en-IN")} mm`).join(", ");
  if (i.type === "WARDROBE") {
    const loft = fit.above ? ` Loft above, ${loftHeight(i, data.rooms.find((r) => r.id === i.roomId)).toLocaleString("en-IN")} mm high.` : "";
    return `${count(fit.modules.length, "bay")}, left to right: ${sized}. ${fit.front === "SLIDING" ? "Sliding" : "Hinged"} doors.${loft}`;
  }
  const over = wallCabinets(data, i, fit).reduce((s, w) => s + w.to - w.from, 0);
  const services = fit.modules.some((m) => m.type === "SINK" || m.type === "HOB") ? " Confirm water, drain and gas points on site." : "";
  return `Left to right: ${sized}.${over ? ` Wall cabinets above, ${over.toLocaleString("en-IN")} mm in all.` : ""}${services}`;
}

/** Each module's rectangle on the plan, to draw it. */
export function moduleRects(data: DesignData, i: DesignItem): { type: ModuleType; x: number; y: number; w: number; h: number }[] {
  const fit = fitOf(data, i), f = footprint(i), a = axis(i);
  let x = 0;
  return (fit?.modules ?? []).map((m) => {
    const from = x;
    x += m.width;
    const start = a.dx + a.dy > 0 ? from : i.width - x;
    return a.dx ? { type: m.type, x: f.x + start, y: f.y, w: m.width, h: f.h } : { type: m.type, x: f.x, y: f.y + start, w: f.w, h: m.width };
  });
}

/* ---------- Kitchen shapes ---------- */

export const KITCHEN_SHAPES = ["STRAIGHT", "L", "U", "PARALLEL", "ISLAND"] as const;
export type KitchenShape = (typeof KITCHEN_SHAPES)[number];
export type Run = { rotation: Rotation; x: number; y: number; width: number; depth: number; island?: boolean };
const LONGEST = 3600, SHORTEST = 900, AISLE = 900;
const ROTATION: Record<Wall, Rotation> = { N: 0, E: 90, S: 180, W: 270 };
type Box = { x: number; y: number; w: number; h: number };
const meet = (a: Box, b: Box) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;

/**
 * Ways to lay out a kitchen shape in a room, best first: longest worktop, then a window over a run. Runs keep clear of
 * `blocked` floor (doors, things that stay) and leave 900 mm to walk between them. The editor checks each and takes the
 * first that is valid.
 */
export function kitchenRuns(room: DesignRoom, shape: KitchenShape, blocked: readonly Box[], windowWalls: readonly Wall[], depth = 600): Run[][] {
  const X1 = room.x + room.width, Y1 = room.y + room.depth;
  /** The free stretches of a strip along a wall, from `lead` (space taken by a run round the corner) to `trail`. */
  const stretches = (wall: Wall, lead: number, trail: number): [number, number][] => {
    const flat = wall === "N" || wall === "S", length = flat ? room.width : room.depth, base = flat ? room.x : room.y;
    const strip: Box = flat ? { x: room.x, y: wall === "N" ? room.y : Y1 - depth, w: room.width, h: depth } : { x: wall === "W" ? room.x : X1 - depth, y: room.y, w: depth, h: room.depth };
    let free: [number, number][] = [[lead, length - trail]];
    for (const b of blocked.filter((x) => meet(x, strip))) {
      const [from, to] = flat ? [b.x - base, b.x + b.w - base] : [b.y - base, b.y + b.h - base];
      free = free.flatMap(([a, z]): [number, number][] => (to <= a || from >= z ? [[a, z]] : [[a, from], [to, z]]));
    }
    return free.filter(([a, z]) => z - a >= SHORTEST);
  };
  const run = (wall: Wall, [a, z]: [number, number], keep: "start" | "end", most = LONGEST): Run => {
    const width = Math.min(most, z - a), from = keep === "start" ? a : z - width, flat = wall === "N" || wall === "S";
    return { rotation: ROTATION[wall], width, depth, x: flat ? room.x + from : wall === "W" ? room.x : X1 - depth, y: flat ? (wall === "N" ? room.y : Y1 - depth) : room.y + from };
  };
  const walls: Wall[] = ["N", "E", "S", "W"], out: Run[][] = [];
  const longest = (s: [number, number][]) => s.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
  // At a corner the first wall's run fills the corner and the other starts where it ends.
  const atStart: Record<Wall, Wall> = { N: "W", S: "W", W: "N", E: "N" };
  const corner = (main: Wall, side: Wall, most = LONGEST): [Run, Run] | null => {
    const mainStart = atStart[main] === side, sideStart = atStart[side] === main, length = main === "N" || main === "S" ? room.width : room.depth, sideLength = side === "N" || side === "S" ? room.width : room.depth;
    const m = stretches(main, 0, 0).find(([a, z]) => (mainStart ? a === 0 : z === length));
    const s = stretches(side, sideStart ? depth : 0, sideStart ? 0 : depth).find(([a, z]) => (sideStart ? a === depth : z === sideLength - depth));
    return m && s ? [run(main, m, mainStart ? "start" : "end", most), run(side, s, sideStart ? "start" : "end")] : null;
  };
  const next: [Wall, Wall][] = [["N", "E"], ["E", "S"], ["S", "W"], ["W", "N"]];
  const wide = (wall: Wall) => (wall === "N" || wall === "S" ? room.depth : room.width) >= 2 * depth + AISLE;
  if (shape === "STRAIGHT" || shape === "ISLAND") for (const w of walls) { const s = longest(stretches(w, 0, 0)); if (s) out.push([run(w, s, "start")]); }
  if (shape === "L") for (const [a, b] of next) for (const pair of [corner(a, b), corner(b, a)]) if (pair) out.push(pair);
  if (shape === "PARALLEL") for (const [a, b] of [["N", "S"], ["W", "E"]] as const) { const p = longest(stretches(a, 0, 0)), q = longest(stretches(b, 0, 0)); if (p && q && wide(a)) out.push([run(a, p, "start"), run(b, q, "start")]); }
  if (shape === "U") for (const mid of walls) {
    const sides: [Wall, Wall] = mid === "N" || mid === "S" ? ["W", "E"] : ["N", "S"];
    const a = corner(mid, sides[0], 5000), b = corner(mid, sides[1], 5000);
    // The middle run must reach both corners.
    const whole = a && b && a[0].width === (mid === "N" || mid === "S" ? room.width : room.depth);
    if (whole && wide(sides[0])) out.push([a[0], a[1], b[1]]);
  }
  if (shape === "ISLAND") for (const [base] of [...out]) {
    out.shift();
    const flat = base!.rotation === 0 || base!.rotation === 180, across = flat ? room.depth : room.width, len = flat ? room.width : room.depth;
    // Run, aisle, island, aisle; and an aisle at both ends of the island.
    const width = Math.min(1800, len - 2 * AISLE);
    if (across < 2 * depth + 2 * AISLE || width < SHORTEST) continue;
    const off = depth + AISLE, along0 = (len - width) / 2;
    const at = { 0: { x: room.x + along0, y: room.y + off }, 180: { x: room.x + along0, y: Y1 - off - depth }, 90: { x: X1 - off - depth, y: room.y + along0 }, 270: { x: room.x + off, y: room.y + along0 } }[base!.rotation];
    // The island faces away from the run, so people can stand on both sides.
    out.push([base!, { rotation: base!.rotation, width, depth, x: Math.round(at.x), y: Math.round(at.y), island: true }]);
  }
  const score = (runs: Run[]) => runs.reduce((s, r) => s + r.width, 0) + (runs.some((r) => !r.island && windowWalls.includes(BACK[r.rotation])) ? 600 : 0);
  return out.sort((a, b) => score(b) - score(a));
}
