/**
 * The Design Studio's editor (SSOT 137.4–137.5): every change to a design, whoever asked for it (fixed rules or an AI
 * model), goes through here. Callers say what to do ("add a desk to bedroom 2"); this file finds the place, checks the
 * fit and writes what happened. So a sentence in `done` is always true, and an AI model never handles coordinates.
 */
import {
  applyDesignPatch,
  checkDesign,
  DESIGN_LIMITS,
  footprint,
  frontZone,
  hangs,
  ITEM_TYPES,
  ROTATIONS,
  type DesignData,
  openingLine,
  sharedLength,
  sharedWall,
  WALLS,
  wallLine,
  type DesignItem,
  type Fit,
  type ModuleType,
  type DesignOpening,
  type DesignPatchOp,
  type DesignRoom,
  type DesignStyle,
  type ItemType,
  type OpeningKind,
  type Rotation,
  type RoomType,
  type Wall,
  type LightFixture,
  type LightPoint,
  type SurfaceFinish,
  type SurfacePart,
} from "./design.ts";
import { FIXTURES, kelvinName, LIGHT_LIMITS, lightsIn, lightSpots, type NewLights } from "./design-lights.ts";
import { WALL_NAMES } from "./design-style.ts";
import { finishProblem, finishText } from "./design-surfaces.ts";
export { WALL_NAMES };
import { atWall, canSlide, changeModule, fitOf, fitProblem, hasFit, kitchenRuns, MODULE_NAMES, moveModule, windowsBehind, withFront, type KitchenShape } from "./design-modules.ts";
import { besideOps, itemsInTheWay, moveRoomOps, openingSpot, wallParts } from "./design-rooms.ts";

/** Where an item goes when the request names no room, best first. */
const HOME_ROOMS: Partial<Record<ItemType, RoomType[]>> = {
  DESK: ["STUDY", "BEDROOM", "LIVING"], WARDROBE: ["BEDROOM"], NIGHTSTAND: ["BEDROOM"], BED_KING: ["BEDROOM"], BED_QUEEN: ["BEDROOM"], BED_SINGLE: ["BEDROOM"],
  FRIDGE: ["KITCHEN"], KITCHEN_COUNTER: ["KITCHEN"], WASHING_MACHINE: ["UTILITY", "BALCONY", "BATHROOM", "KITCHEN"], DINING_TABLE: ["DINING", "LIVING"],
  TOILET: ["BATHROOM"], BASIN: ["BATHROOM"], SHOWER: ["BATHROOM"], BATHTUB: ["BATHROOM"], STORAGE: ["LIVING", "PASSAGE", "BEDROOM"], TV: ["LIVING", "BEDROOM"],
};
const ANY_ROOM: RoomType[] = ["LIVING", "BEDROOM", "OTHER"];
export const homeRooms = (data: DesignData, type: ItemType): DesignRoom[] => (HOME_ROOMS[type] ?? ANY_ROOM).flatMap((h) => data.rooms.filter((r) => r.type === h));

/* ---------- Finding a free spot ---------- */

const STEP = 100;
/** The wall an item's back is against, by its rotation (0 faces down the plan). */
const WALL_BACKS: Record<Rotation, Wall> = { 0: "N", 90: "E", 180: "S", 270: "W" };
/** Clear floor kept inside a door. */
const DOOR_CLEAR = 800;

/** The floor on both sides of every door (or window) in the home, so a door belonging to the next room counts too. */
function openingZones(data: DesignData, windows: boolean) {
  return data.openings
    .filter((o) => (o.kind === "WINDOW") === windows)
    .flatMap((o) => {
      const r = data.rooms.find((x) => x.id === o.roomId);
      if (!r) return [];
      const d = windows ? 300 : DOOR_CLEAR;
      if (o.wall === "N" || o.wall === "S") return [{ x: r.x + o.offset, y: (o.wall === "N" ? r.y : r.y + r.depth) - d, w: o.width, h: 2 * d }];
      return [{ x: (o.wall === "W" ? r.x : r.x + r.width) - d, y: r.y + o.offset, w: 2 * d, h: o.width }];
    });
}

/** What a piece belongs with. */
export const GOES_WITH: Partial<Record<ItemType, readonly ItemType[]>> = {
  CHAIR: ["DINING_TABLE", "DESK"], NIGHTSTAND: ["BED_KING", "BED_QUEEN", "BED_SINGLE"], COFFEE_TABLE: ["SOFA"], RUG: ["SOFA", "BED_KING", "BED_QUEEN", "BED_SINGLE"],
};
/**
 * Where people put these: chairs around a table, bedside tables on both sides of the bed, a coffee table and a rug in front
 * of the sofa. Best first; findSpot() still checks each of them.
 */
function besidePartner(others: readonly DesignItem[], item: DesignItem): DesignItem[] {
  const out: DesignItem[] = [];
  for (const type of GOES_WITH[item.type] ?? []) for (const p of others.filter((i) => i.type === type)) {
    /** By the partner's own directions: across its width from its middle, and forward from its back. The turn is the piece's, seen from the partner. */
    const put = (across: number, forward: number, turn: Rotation) => {
      const f = footprint(p), rotation = ((p.rotation + turn) % 360) as Rotation, g = footprint({ ...item, rotation }), mid = { x: f.x + f.w / 2, y: f.y + f.h / 2 }, on = forward - p.depth / 2;
      const [dx, dy] = p.rotation === 0 ? [across, on] : p.rotation === 180 ? [-across, -on] : p.rotation === 90 ? [-on, across] : [on, -across];
      out.push({ ...item, rotation, x: Math.round(mid.x + dx - g.w / 2), y: Math.round(mid.y + dy - g.h / 2) });
    };
    const W = p.width, D = p.depth, w = item.width, d = item.depth;
    if (item.type === "NIGHTSTAND") for (const s of [-1, 1]) put(s * (W / 2 + w / 2 + 40), d / 2, 0);
    else if (item.type === "COFFEE_TABLE") put(0, D + 400 + d / 2, 0);
    else if (item.type === "RUG") put(0, type === "SOFA" ? D - 150 + d / 2 : D, 0);
    else if (type === "DESK") put(0, D + d / 2 + 20, 180);
    else {
      const n = Math.max(1, Math.floor(W / 600));
      for (let k = 0; k < n; k++) for (const front of [true, false]) put(((k + 0.5) / n - 0.5) * W, front ? D + d / 2 + 10 : -d / 2 - 10, front ? 180 : 0);
      for (const s of [-1, 1]) put(s * (W / 2 + d / 2 + 10), D / 2, s < 0 ? 270 : 90);
    }
  }
  return out;
}

/**
 * The first place in the room where the item fits: beside what it belongs with, or back to a wall, clear of doors, with nobody's door space blocked;
 * then the same with door space or a covered window ignored. `avoid` is a place not to choose again; `wall` keeps to one wall.
 */
export function findSpot(data: DesignData, room: DesignRoom, item: DesignItem, opts: { avoid?: { x: number; y: number }; wall?: Wall | null } = {}): DesignItem | null {
  const { avoid, wall } = opts;
  const others = data.items.filter((i) => i.roomId === room.id && i.id !== item.id);
  const local = (i: DesignItem): DesignData => ({ rooms: [room], openings: [], items: [...others, i], style: null });
  const blockedBefore = checkDesign({ rooms: [room], openings: [], items: others, style: null }, { base: data }).warnings.filter((w) => w.code === "front-clearance").length;
  const doors = openingZones(data, false);
  // Tall items should not stand in front of a window.
  const wallOnly = hangs(item.type), windows = item.height > 1000 || wallOnly ? openingZones(data, true) : [];
  const overlay = "overlay" in ITEM_TYPES[item.type] && !wallOnly;
  const candidates: DesignItem[] = [];
  const add = (rotation: Rotation, x: number, y: number) => candidates.push({ ...item, roomId: room.id, rotation, x: Math.round(x), y: Math.round(y) });
  if (overlay && !wall) {
    const f = footprint({ ...item, rotation: 0 });
    add(0, room.x + (room.width - f.w) / 2, room.y + (room.depth - f.h) / 2);
  }
  // A TV goes above its unit when there is one.
  if (wallOnly) for (const u of others.filter((i) => i.type === "TV_UNIT" && (!wall || WALL_BACKS[i.rotation] === wall))) {
    const f = footprint(u), g = footprint({ ...item, rotation: u.rotation });
    add(u.rotation, u.rotation === 90 ? f.x + f.w - g.w : u.rotation === 270 ? f.x : f.x + (f.w - g.w) / 2, u.rotation === 180 ? f.y + f.h - g.h : u.rotation === 0 ? f.y : f.y + (f.h - g.h) / 2);
  }
  for (const rotation of ROTATIONS) {
    if (wall && WALL_BACKS[rotation] !== wall) continue;
    const f = footprint({ ...item, rotation });
    if (f.w > room.width || f.h > room.depth) continue;
    const alongX = rotation === 0 || rotation === 180;
    const run = alongX ? room.width - f.w : room.depth - f.h;
    const stops: number[] = [];
    for (let s = 0; s < run; s += STEP) stops.push(s);
    stops.push(run);
    for (const s of stops) {
      if (rotation === 0) add(0, room.x + s, room.y);
      else if (rotation === 180) add(180, room.x + s, room.y + room.depth - f.h);
      else if (rotation === 90) add(90, room.x + room.width - f.w, room.y + s);
      else add(270, room.x, room.y + s);
    }
  }
  const inside = (z: { x: number; y: number; w: number; h: number }) => z.x >= room.x && z.y >= room.y && z.x + z.w <= room.x + room.width && z.y + z.h <= room.y + room.depth;
  if (!wall) for (const c of besidePartner(others, item)) {
    const f = footprint(c), check = checkDesign(local(c), { base: data });
    if ((avoid && Math.abs(c.x - avoid.x) < 100 && Math.abs(c.y - avoid.y) < 100) || !inside(f) || (!overlay && doors.some((z) => f.x < z.x + z.w && z.x < f.x + f.w && f.y < z.y + z.h && z.y < f.y + f.h))) continue;
    if (!check.errors.length && check.warnings.filter((w) => w.code === "front-clearance").length <= blockedBefore) return c;
  }
  let fallback: DesignItem | null = null;
  for (const c of candidates) {
    if (avoid && Math.abs(c.x - avoid.x) < 600 && Math.abs(c.y - avoid.y) < 600) continue;
    const f = footprint(c);
    const on = (z: { x: number; y: number; w: number; h: number }) => f.x < z.x + z.w && z.x < f.x + f.w && f.y < z.y + z.h && z.y < f.y + f.h;
    if (!overlay && doors.some(on)) continue;
    const check = checkDesign(local(c), { base: data });
    if (check.errors.length) continue;
    if (check.warnings.filter((w) => w.code === "front-clearance").length <= blockedBefore) {
      // Room to stand in front, even for items with no doors of their own (a sofa facing a wall 10 cm away is no use).
      const z = frontZone(c, 500);
      const free = overlay || inside(z);
      if (free && !windows.some(on)) return c;
    }
    fallback ??= c;
  }
  return fallback;
}

/* ---------- Words ---------- */

export const mmText = (mm: number) => `${mm.toLocaleString("en-IN")} mm`;
export const lower = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const one = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${lower(name)}`;
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const orList = (rooms: DesignRoom[]) => rooms.map((r) => r.name).join(" or ");
const andList = (rooms: DesignRoom[]) => (rooms.length > 4 ? `${rooms.length} rooms` : rooms.map((r) => r.name).join(", ").replace(/, ([^,]*)$/, " and $1"));
const plural = (name: string) => (/shelf$/.test(name) ? name.replace(/shelf$/, "shelves") : /sh$/.test(name) ? `${name}es` : `${name}s`);
const SIDE_TEXT: Record<Wall, string> = { N: "above", E: "to the right of", S: "below", W: "to the left of" };
/** The door to the home: on a wall no other room shares. */
export const MAIN_DOOR = "main door";
export type NewOpening = { kind: OpeningKind; name?: string; width?: number };
const OPENING_SPEC: Record<OpeningKind, { name: string; width: number; min: number }> = { DOOR: { name: "door", width: 900, min: 700 }, WINDOW: { name: "window", width: 1200, min: 500 }, OPENING: { name: "opening", width: 1200, min: 700 } };

/* ---------- The editor ---------- */

export type NewItem = { type: ItemType; name?: string; width?: number; depth?: number; height?: number; finish?: string | null };
export type DesignEditor = ReturnType<typeof createDesignEditor>;

/** Each method returns whether it changed the design; the sentence is in `done`, or the reason it could not in `notes`. */
export function createDesignEditor(start: DesignData) {
  let now = start;
  let ops: DesignPatchOp[] = [], done: string[] = [];
  const notes: string[] = [];
  const room = (id: string) => now.rooms.find((r) => r.id === id);

  const apply = (more: DesignPatchOp[], said: string): boolean => {
    const next = applyDesignPatch(now, more);
    if (next.problems.length || ops.length + more.length > DESIGN_LIMITS.patchOps || checkDesign(next.data, { base: now }).errors.length) return false;
    for (const i of now.items) if (i.product && next.data.items.some((x) => x.id === i.id && !x.product)) notes.push(`${i.name} is only made as it is, so this is now a plain ${lower(ITEM_TYPES[i.type].name)}, not that product.`);
    now = next.data;
    ops.push(...more);
    done.push(said);
    return true;
  };
  const together = (f: () => boolean): boolean => {
    const before = { now, ops: [...ops], done: [...done] };
    if (f()) return true;
    ({ now, ops, done } = before);
    return false;
  };
  const refuse = (why: string) => {
    notes.push(why);
    return false;
  };
  const newId = (type: ItemType | OpeningKind) => {
    const base = type.toLowerCase().replace(/_/g, "-");
    let n = 1;
    while ([...now.items, ...now.rooms, ...now.openings, ...(now.lights ?? [])].some((x) => x.id === `${base}-${n}`)) n++;
    return `${base}-${n}`;
  };
  /** "Cream rug": what it is called in a reply. */
  const calledOf = (n: NewItem) => { const name = n.name ?? ITEM_TYPES[n.type].name; return n.finish && !name.toLowerCase().includes(n.finish.toLowerCase()) ? `${n.finish} ${lower(name)}` : name; };
  const place = (n: NewItem, r: DesignRoom, wall?: Wall | null): boolean => {
    const spec = ITEM_TYPES[n.type], name = n.name ?? spec.name, called = calledOf(n);
    const item: DesignItem = { id: newId(n.type), roomId: r.id, type: n.type, name, x: 0, y: 0, width: n.width ?? spec.width, depth: n.depth ?? spec.depth, height: n.height ?? spec.height, rotation: 0, status: "PROPOSED", finish: n.finish ?? null };
    const spot = findSpot(now, r, item, { wall });
    return spot !== null && apply([{ op: "addItem", item: spot }], `Added ${one(called)} (${mmText(item.width)} wide) ${wall ? `on the ${WALL_NAMES[wall]} wall of` : "in"} ${r.name}.`);
  };
  const noFit = (n: NewItem, where: DesignRoom[], another = false) => {
    const spec = ITEM_TYPES[n.type], name = n.name ?? spec.name;
    return refuse(`${upper(another ? `another ${lower(name)}` : one(name))} ${mmText(n.width ?? spec.width)} wide does not fit in ${orList(where)} with what is there now.`);
  };

  return {
    get data() { return now; },
    get ops() { return ops; },
    get done() { return done; },
    notes,
    room,

    /** Adds the item (or several) in the first of these rooms with space; a wall is a wish, not a condition. */
    add(n: NewItem, rooms: DesignRoom[], count = 1, wall?: Wall | null): boolean {
      const name = n.name ?? ITEM_TYPES[n.type].name;
      if (!rooms.length) return refuse(`Tell me which room the ${lower(name)} should go in.`);
      const wanted = Math.min(6, Math.max(1, Math.round(count))), before = done.length;
      let added = 0, elsewhere = false;
      while (added < wanted && rooms.some((r) => (wall && place(n, r, wall)) || (place(n, r) && (elsewhere ||= Boolean(wall), true)))) added++;
      if (elsewhere) notes.push(`There was no free place on the ${WALL_NAMES[wall!]} wall for ${wanted > 1 ? "all of them" : `the ${lower(name)}`}, so I used another.`);
      // Said once: "Added 2 plants (450 mm wide) in Living and dining."
      const said = done.slice(before);
      if (added > 1 && new Set(said).size === 1) done.splice(before, said.length, said[0]!.replace(`Added ${one(calledOf(n))} (`, `Added ${added} ${lower(plural(calledOf(n)))} (`));
      if (added < wanted) noFit(n, rooms, added > 0);
      return added > 0;
    },
    /** One in each room ("both bedrooms"). */
    addToEach(n: NewItem, rooms: DesignRoom[]): boolean {
      const failed = rooms.filter((r) => !place(n, r));
      if (failed.length) noFit(n, failed);
      return failed.length < rooms.length;
    },
    remove(i: DesignItem): boolean {
      return apply([{ op: "removeItem", id: i.id }], `Removed ${lower(i.name)} from ${room(i.roomId)?.name ?? "the design"}.`);
    },
    resize(i: DesignItem, to: { width?: number; depth?: number; height?: number }): boolean {
      const r = room(i.roomId)!, max = DESIGN_LIMITS.itemMm;
      const width = to.width ?? i.width, depth = to.depth ?? i.depth, height = to.height ?? i.height;
      if (width === i.width && depth === i.depth && height === i.height) return refuse(`${i.name} already has that size.`);
      if (width !== i.width && (width < 200 || width > max)) return refuse(`${i.name} can be between 200 mm and ${mmText(max)} wide.`);
      const set = { width, depth, height };
      const parts = [width !== i.width && `${mmText(width)} wide (was ${mmText(i.width)})`, depth !== i.depth && `${mmText(depth)} deep (was ${mmText(i.depth)})`, height !== i.height && `${mmText(height)} high (was ${mmText(i.height)})`].filter(Boolean);
      const what = `${i.name} in ${r.name} is now ${parts.join(", ")}.`;
      // In place first, growing evenly to both sides, then to either side; then any free spot in the room.
      const grow = width - i.width, along = i.rotation === 0 || i.rotation === 180 ? "x" : "y";
      for (const back of [grow / 2, 0, grow]) if (apply([{ op: "updateItem", id: i.id, set: { ...set, [along]: Math.round(i[along] - back) } }], what)) return true;
      const spot = findSpot(now, r, { ...i, ...set });
      if (spot && apply([{ op: "updateItem", id: i.id, set: { ...set, x: spot.x, y: spot.y, rotation: spot.rotation } }], `${what} I moved it to a wall where it fits.`)) return true;
      return refuse(width !== i.width ? `${i.name} at ${mmText(width)} wide does not fit in ${r.name}, so it stays at ${mmText(i.width)}.` : `${i.name} does not fit in ${r.name} at that size, so it stays as it is.`);
    },
    /** A real product (catalog.ts) in place of an item, against the same wall; or new, when there is none. */
    useProduct(p: { id: string; type: ItemType; name: string; width: number; depth: number; height: number; variants: { id: string; name: string }[] }, variantId: string, at: DesignItem | null, rooms: DesignRoom[]): boolean {
      const v = p.variants.find((x) => x.id === variantId) ?? p.variants[0], size = `${p.width.toLocaleString("en-IN")} × ${p.depth.toLocaleString("en-IN")} × ${mmText(p.height)}`;
      if (!v) return refuse(`${p.name} has no colours to choose from.`);
      const is = { type: p.type, name: p.name.slice(0, 60), width: p.width, depth: p.depth, height: p.height, finish: v.name, status: "PROPOSED" as const, product: { id: p.id, variantId: v.id } };
      if (!at) {
        for (const r of rooms) { const spot = findSpot(now, r, { ...is, id: newId(p.type), roomId: r.id, x: 0, y: 0, rotation: 0 }); if (spot && apply([{ op: "addItem", item: spot }], `Added ${p.name} (${size}, ${lower(v.name)}) in ${r.name}.`)) return true; }
        return refuse(rooms.length ? `${p.name} (${size}) does not fit in ${orList(rooms)} with what is there now.` : `Tell me which room ${p.name} should go in.`);
      }
      const r = room(at.roomId)!, f = footprint(at), g = footprint({ ...at, ...is }), across = at.rotation === 0 || at.rotation === 180, what = at.product?.id === p.id ? `${p.name} in ${r.name} is now ${lower(v.name)}.` : `${p.name} (${size}, ${lower(v.name)}) replaces ${lower(at.name)} in ${r.name}.`;
      // Its back stays where the old back was; centred first, then lined up with either end.
      const back = { x: at.rotation === 90 ? f.x + f.w - g.w : f.x, y: at.rotation === 180 ? f.y + f.h - g.h : f.y }, spare = across ? f.w - g.w : f.h - g.h;
      const put = (x: number, y: number, rotation: Rotation, said: string) => together(() => apply([{ op: "updateItem", id: at.id, set: { ...is, x: Math.round(x), y: Math.round(y), rotation } }], said));
      for (const s of [spare / 2, 0, spare]) if (put(back.x + (across ? s : 0), back.y + (across ? 0 : s), at.rotation, what)) return true;
      const spot = findSpot(now, r, { ...at, ...is });
      if (spot && put(spot.x, spot.y, spot.rotation, `${what} I moved it to a wall where it fits.`)) return true;
      return refuse(`${p.name} (${size}) does not fit in ${r.name} with what is there now.`);
    },
    moveToRoom(i: DesignItem, rooms: DesignRoom[], wall?: Wall | null): boolean {
      for (const r of rooms) {
        const wished = wall && findSpot(now, r, i, { wall }), spot = wished || findSpot(now, r, i);
        if (spot && apply([{ op: "updateItem", id: i.id, set: { roomId: r.id, x: spot.x, y: spot.y, rotation: spot.rotation } }], `Moved ${lower(i.name)} to ${wished ? `the ${WALL_NAMES[wall]} wall of ` : ""}${r.name}.`)) {
          if (wall && !wished) notes.push(`There was no free place on the ${WALL_NAMES[wall]} wall of ${r.name}, so I used another.`);
          return true;
        }
      }
      return refuse(`${i.name} does not fit in ${orList(rooms)} with what is there now.`);
    },
    /** Another place in the same room; with a wall, that wall or nothing. */
    /** To any other wall: "away from the north wall". */
    moveOff(i: DesignItem, wall: Wall): boolean {
      const r = room(i.roomId)!;
      for (const w of WALLS) {
        const spot = w === wall ? null : findSpot(now, r, i, { wall: w });
        // A place in the corner still touches the wall to avoid.
        const f = spot && footprint(spot), l = wallLine(r, wall);
        if (!spot || !f || Math.min(...(l.across === "x" ? [f.y, f.y + f.h] : [f.x, f.x + f.w]).map((v) => Math.abs(v - l.at))) < 200) continue;
        if (apply([{ op: "updateItem", id: i.id, set: { x: spot.x, y: spot.y, rotation: spot.rotation } }], `Moved ${lower(i.name)} away from the ${WALL_NAMES[wall]} wall of ${r.name}, to the ${WALL_NAMES[w]} wall.`)) return true;
      }
      return refuse(`There is no free place for ${lower(i.name)} in ${r.name} away from the ${WALL_NAMES[wall]} wall.`);
    },
    moveElsewhere(i: DesignItem, wall?: Wall | null): boolean {
      const r = room(i.roomId)!;
      const spot = findSpot(now, r, i, wall ? { wall } : { avoid: { x: i.x, y: i.y } });
      if (spot && apply([{ op: "updateItem", id: i.id, set: { x: spot.x, y: spot.y, rotation: spot.rotation } }], wall ? `Moved ${lower(i.name)} to the ${WALL_NAMES[wall]} wall of ${r.name} on the plan.` : `Moved ${lower(i.name)} to another place in ${r.name}.`)) return true;
      return refuse(wall ? `There is no free place for ${lower(i.name)} on the ${WALL_NAMES[wall]} wall of ${r.name}.` : `There is no other free place for ${lower(i.name)} in ${r.name}.`);
    },
    nudge(i: DesignItem, dir: "left" | "right" | "up" | "down", by: number): boolean {
      const [dx, dy] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[dir] as [number, number];
      if (apply([{ op: "updateItem", id: i.id, set: { x: i.x + dx * by, y: i.y + dy * by } }], `Moved ${lower(i.name)} ${mmText(by)} ${dir} on the plan.`)) return true;
      return refuse(`${i.name} cannot move ${mmText(by)} ${dir}: a wall or another item is in the way.`);
    },
    turn(i: DesignItem): boolean {
      const r = room(i.roomId)!, rotation = ((i.rotation + 90) % 360) as Rotation;
      const a = footprint(i), b = footprint({ ...i, rotation });
      const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(Math.max(v, lo), hi));
      // Around its middle, kept inside the room.
      const x = clamp(a.x + (a.w - b.w) / 2, r.x, r.x + r.width - b.w), y = clamp(a.y + (a.h - b.h) / 2, r.y, r.y + r.depth - b.h);
      if (apply([{ op: "updateItem", id: i.id, set: { rotation, x, y } }], `Turned ${lower(i.name)} a quarter turn.`)) return true;
      return refuse(`${i.name} cannot turn where it is: there is not enough space around it.`);
    },
    keep(i: DesignItem): boolean {
      if (i.status === "EXISTING") return refuse(`${i.name} is already marked as yours.`);
      return apply([{ op: "updateItem", id: i.id, set: { status: "EXISTING" } }], `Marked ${lower(i.name)} as yours, so it stays. Tell me its width if it is not ${mmText(i.width)}.`);
    },
    setFinish(i: DesignItem, finish: string): boolean {
      if (i.finish?.toLowerCase() === finish.toLowerCase()) return refuse(`${i.name} in ${room(i.roomId)!.name} already has that finish.`);
      return apply([{ op: "updateItem", id: i.id, set: { finish } }], `Finish of ${lower(i.name)} in ${room(i.roomId)!.name}: ${finish}.`);
    },
    /* Inside wardrobes and kitchens (design-modules.ts). */

    setFit(i: DesignItem, fit: Fit, said: string): boolean {
      const why = fitProblem({ ...i, fit }, room(i.roomId));
      return why ? refuse(why) : apply([{ op: "updateItem", id: i.id, set: { fit } }], said) || refuse(`${i.name} could not be changed.`);
    },
    /** The inside to change, or null with the reason said. */
    inside(i: DesignItem): Fit | null {
      if (hasFit(i)) return fitOf(now, i);
      refuse(i.status === "EXISTING" ? `The ${lower(i.name)} in ${room(i.roomId)!.name} is yours, so it stays as it is.` : `${i.name} has no inside to change.`);
      return null;
    },
    setFront(i: DesignItem, front: Fit["front"]): boolean {
      const fit = this.inside(i), name = `${lower(i.name)} in ${room(i.roomId)!.name}`;
      if (!fit) return false;
      if (fit.front === front) return refuse(`The ${name} already has ${front.toLowerCase()} doors.`);
      if (front === "SLIDING" && !canSlide(i.width)) return refuse(`Sliding doors need a wardrobe at least 1,200 mm wide; the ${name} is ${mmText(i.width)}.`);
      return this.setFit(i, withFront(fit, i.width, front), `${front === "SLIDING" ? "Sliding" : "Hinged"} doors for the ${name}.`);
    },
    /** A wardrobe's loft, or a kitchen's wall cabinets. */
    setAbove(i: DesignItem, above: boolean): boolean {
      const fit = this.inside(i), what = i.type === "WARDROBE" ? "a loft above" : "wall cabinets above", name = `the ${lower(i.name)} in ${room(i.roomId)!.name}`;
      if (!fit) return false;
      if (fit.above === above) return refuse(above ? `There is already ${what} ${name}.` : `There is nothing above ${name}.`);
      return this.setFit(i, { ...fit, above }, above ? `Added ${what} ${name}.` : `Removed ${what} ${name}.`);
    },
    putInside(i: DesignItem, type: ModuleType): boolean {
      const fit = this.inside(i), made = fit && changeModule(fit, i.type, type), name = `the ${lower(i.name)} in ${room(i.roomId)!.name}`;
      if (!fit) return false;
      if (!made) return refuse(`There is no part of ${name} left to change to ${MODULE_NAMES[type]}.`);
      return this.setFit(i, made.fit, `Part ${made.at + 1} from the left of ${name} is now ${MODULE_NAMES[type]}, instead of ${MODULE_NAMES[fit.modules[made.at]!.type]}.`);
    },
    takeOut(i: DesignItem, type: ModuleType): boolean {
      const fit = this.inside(i), name = `the ${lower(i.name)} in ${room(i.roomId)!.name}`, plain: ModuleType = i.type === "WARDROBE" ? "HANGING" : "CUPBOARD";
      if (!fit) return false;
      if (type === plain || !fit.modules.some((m) => m.type === type)) return refuse(`There are no ${MODULE_NAMES[type]} to take out of ${name}.`);
      return this.setFit(i, { ...fit, modules: fit.modules.map((m) => (m.type === type ? { ...m, type: plain } : m)) }, `Changed the ${MODULE_NAMES[type]} in ${name} to ${MODULE_NAMES[plain]}.`);
    },
    /** Moves the sink or hob along its run. */
    moveService(r: DesignRoom, type: "SINK" | "HOB", to: "left" | "right" | "window"): boolean {
      const run = now.items.find((i) => i.roomId === r.id && i.type === "KITCHEN_COUNTER" && fitOf(now, i)?.modules.some((m) => m.type === type)), name = MODULE_NAMES[type];
      if (!run) return refuse(`There is no ${name} on a kitchen counter in ${r.name} that I can move.`);
      const w = to === "window" ? windowsBehind(now, run)[0] : null;
      if (to === "window" && !w) return refuse(`There is no window behind the counter with the ${name}.`);
      const fit = fitOf(now, run)!, next = moveModule(fit, type, w ? (w.from + w.to) / 2 : (to as "left" | "right"));
      if (!next || JSON.stringify(next) === JSON.stringify(fit)) return refuse(`The ${name} is already ${to === "window" ? "as near the window as it can be" : `at the ${to}`}.`);
      return this.setFit(run, next, `Moved the ${name} ${to === "window" ? "under the window" : `to the ${to}, seen from the front`}.`);
    },
    swapServices(r: DesignRoom): boolean {
      const runs = now.items.filter((i) => i.roomId === r.id && i.type === "KITCHEN_COUNTER" && hasFit(i)).map((i) => ({ i, fit: fitOf(now, i)! })).filter(({ fit }) => fit.modules.some((m) => m.type === "SINK" || m.type === "HOB"));
      const has = (t: ModuleType) => runs.some(({ fit }) => fit.modules.some((m) => m.type === t));
      if (!has("SINK") || !has("HOB")) return refuse(`${r.name} does not have both a sink and a hob to swap.`);
      const flip = (t: ModuleType): ModuleType => (t === "SINK" ? "HOB" : t === "HOB" ? "SINK" : t);
      return apply(runs.map(({ i, fit }) => ({ op: "updateItem" as const, id: i.id, set: { fit: { ...fit, modules: fit.modules.map((m) => ({ ...m, type: flip(m.type) })) } } })), `Swapped the sink and the hob in ${r.name}.`);
    },
    /**
     * Lays the kitchen out again in a shape. Counters are replaced; the fridge and washing machine find a new place;
     * everything else and whatever the customer owns stays where it is.
     */
    layKitchen(r: DesignRoom, shape: KitchenShape, finish: string | null): boolean {
      const old = now.items.filter((i) => i.roomId === r.id && i.type === "KITCHEN_COUNTER"), names: Record<KitchenShape, string> = { STRAIGHT: "a straight kitchen", L: "an L-shaped kitchen", U: "a U-shaped kitchen", PARALLEL: "a parallel kitchen", ISLAND: "a kitchen with an island" };
      if (old.some((i) => i.status === "EXISTING")) return refuse(`The kitchen counter in ${r.name} is yours, so I left the kitchen as it is.`);
      const movable = now.items.filter((i) => i.roomId === r.id && i.status === "PROPOSED" && (i.type === "FRIDGE" || i.type === "WASHING_MACHINE"));
      const stays = now.items.filter((i) => i.roomId === r.id && !old.includes(i) && !movable.includes(i) && !("overlay" in ITEM_TYPES[i.type])).map(footprint);
      const doors = openingZones(now, false), windows = now.openings.filter((o) => o.kind === "WINDOW").flatMap((o) => WALLS.filter((w) => sharedLength(openingLine(o, room(o.roomId)!), wallLine(r, w)) > 1));
      // Also try with a corner kept free for the fridge, where a full-length counter would leave it no place.
      const keep = 720, corners = movable.length ? [[r.x, r.y], [r.x + r.width - keep, r.y], [r.x, r.y + r.depth - keep], [r.x + r.width - keep, r.y + r.depth - keep]].map(([x, y]) => [{ x: x!, y: y!, w: keep, h: keep }]) : [];
      /** Wall cabinets stay when the shape changes. */
      const cabinets = old.some((i) => i.fit?.above), keepAbove = () => {
        const runs = cabinets ? now.items.filter((i) => i.roomId === r.id && i.type === "KITCHEN_COUNTER" && atWall(now, i)) : [];
        if (runs.length) apply(runs.map((i) => ({ op: "updateItem" as const, id: i.id, set: { fit: { ...fitOf(now, i)!, above: true } } })), "The wall cabinets stay.");
        return true;
      };
      let second: { ops: DesignPatchOp[]; runs: number } | null = null, tried = 0;
      for (const free of [[], ...corners]) {
        for (const runs of kitchenRuns(r, shape, [...doors, ...stays, ...free], windows)) {
          if (++tried > 40) break;
          const ids = new Set([...now.items, ...now.rooms, ...now.openings].filter((x) => !old.some((o) => o.id === x.id)).map((x) => x.id));
          const added = runs.map((run): DesignItem => {
            let n = 1;
            while (ids.has(`kitchen-counter-${n}`)) n++;
            ids.add(`kitchen-counter-${n}`);
            return { id: `kitchen-counter-${n}`, roomId: r.id, type: "KITCHEN_COUNTER", name: run.island ? "Kitchen island" : "Kitchen counter", x: run.x, y: run.y, width: run.width, depth: run.depth, height: ITEM_TYPES.KITCHEN_COUNTER.height, rotation: run.rotation, status: "PROPOSED", finish: finish ?? old[0]?.finish ?? null };
          });
          const ops: DesignPatchOp[] = [...old.map((o) => ({ op: "removeItem" as const, id: o.id })), ...added.map((item) => ({ op: "addItem" as const, item }))];
          let next = applyDesignPatch({ ...now, items: now.items.filter((i) => !movable.includes(i)) }, ops).data, placed = true;
          if (checkDesign(next, { base: now }).errors.length) continue;
          const place = (i: { x: number; y: number; width: number; rotation: number }) => [i.x, i.y, i.width, i.rotation].join();
          if (old.length === added.length && old.every((o) => added.some((a) => place(a) === place(o)))) return refuse(`${r.name} already has ${names[shape]}.`);
          for (const m of movable) {
            const spot = findSpot(next, r, m);
            if (!spot) { placed = false; break; }
            next = { ...next, items: [...next.items, spot] };
            ops.push({ op: "updateItem", id: m.id, set: { x: spot.x, y: spot.y, rotation: spot.rotation } });
          }
          if (!placed) continue;
          const tight = checkDesign(next, { base: now }).warnings.some((w) => w.code === "front-clearance" && w.ids.some((id) => next.items.find((i) => i.id === id)?.roomId === r.id));
          if (!tight && apply(ops, `Laid out ${names[shape]} in ${r.name}: ${runs.map((x) => mmText(x.width)).join(" and ")} of counter.`)) return keepAbove();
          second ??= { ops, runs: runs.reduce((s, x) => s + x.width, 0) };
        }
      }
      if (second && apply(second.ops, `Laid out ${names[shape]} in ${r.name}, ${mmText(second.runs)} of counter.`)) return keepAbove();
      return refuse(`There is no space for ${names[shape]} in ${r.name} (${mmText(r.width)} × ${mmText(r.depth)}) with its doors${stays.length ? " and what stands there" : ""}. ${shape === "STRAIGHT" ? "Try moving a door." : "Try a straight kitchen."}`);
    },
    setNorth(side: Wall): boolean {
      if (now.north === side) return refuse(`North is already at the ${WALL_NAMES[side]} of the plan.`);
      return apply([{ op: "setNorth", side }], `North is at the ${WALL_NAMES[side]} of the plan.`);
    },
    setStyle(style: DesignStyle): boolean {
      if (now.style?.name === style.name && now.style.notes === style.notes) return refuse(`The design already uses ${style.name}.`);
      return apply([{ op: "setStyle", style }], `Style set to ${style.name}: ${lower(style.notes)}`);
    },
    /** Floors or walls of one or more rooms; null goes back to the plain ones. */
    setSurface(rooms: DesignRoom[], part: SurfacePart, finish: SurfaceFinish | null): boolean {
      const same = (r: DesignRoom) => JSON.stringify(r.surfaces?.[part] ?? null) === JSON.stringify(finish), change = rooms.filter((r) => !same(r)), names = andList(rooms);
      const why = finish && finishProblem(finish, part, names);
      if (why) return refuse(why);
      const what = part === "floor" ? "floor" : "walls";
      if (!change.length) return refuse(finish ? `The ${what} of ${names} already ${part === "floor" ? "has" : "have"} that finish.` : `The ${what} of ${names} ${part === "floor" ? "has" : "have"} no finish of their own to remove.`);
      return apply(change.map((r) => ({ op: "setSurface", roomId: r.id, part, finish })), `${upper(what)} of ${andList(change)}: ${finish ? lower(finishText(finish)) : part === "floor" ? "back to the style's own floor" : "back to plain walls"}.`) || refuse(`The ${what} of ${names} could not be changed.`);
    },
    /** Adds lights of one kind. The same kind in the same room is laid out again, not doubled; lamps and pendants add up. */
    addLights(r: DesignRoom, n: NewLights): boolean {
      const f = FIXTURES[n.fixture], had = lightsIn(now, r), adds = n.fixture === "PENDANT" || n.fixture === "FLOOR_LAMP" || (n.fixture === "WALL" && n.at !== undefined);
      const spots = lightSpots(now, r, n), wanted = n.count ?? spots.length;
      if (!spots.length) return refuse(`There is no free place for ${one(f.name)} in ${r.name}.`);
      const like = had.find((l) => l.fixture === n.fixture), kelvin = n.kelvin ?? like?.kelvin ?? had[0]?.kelvin ?? f.kelvin, brightness = n.brightness ?? like?.brightness ?? f.brightness;
      const near = (a: { x: number; y: number }) => (l: LightPoint) => l.fixture === n.fixture && Math.hypot(l.x - a.x, l.y - a.y) < 200;
      const keep = adds ? had.filter((l) => !spots.some((s) => near(s)(l))) : had.filter((l) => l.fixture !== n.fixture);
      const ids = new Set([...now.items, ...now.rooms, ...now.openings, ...(now.lights ?? [])].map((x) => x.id));
      for (const l of had) if (!keep.includes(l)) ids.delete(l.id);
      const lights = spots.map((s): LightPoint => { let k = 1; while (ids.has(`light-${k}`)) k++; ids.add(`light-${k}`); return { id: `light-${k}`, roomId: r.id, kind: f.kind, fixture: n.fixture, ...s, kelvin, brightness }; });
      const plain = (ls: LightPoint[]) => JSON.stringify(ls.map(({ id: _id, ...l }) => l));
      if (plain([...keep, ...lights]) === plain([...keep, ...had.filter((l) => !keep.includes(l))])) return refuse(`${r.name} already has ${spots.length === 1 ? one(f.name) : `these ${f.plural}`}.`);
      if (keep.length + lights.length > LIGHT_LIMITS.perRoom) return refuse(`${r.name} can have up to ${LIGHT_LIMITS.perRoom} lights.`);
      if (lights.length < wanted) notes.push(`Only ${lights.length} of ${wanted} ${f.plural} fit in ${r.name}.`);
      return apply([{ op: "setLights", roomId: r.id, lights: [...keep, ...lights] }], `Added ${lights.length === 1 ? one(f.name) : `${lights.length} ${f.plural}`} (${kelvinName(kelvin)}, ${kelvin.toLocaleString("en-IN")} K) ${n.at ? `at the ${lower(n.at.name)} in` : "in"} ${r.name}.`) || refuse(`The lights in ${r.name} could not be added.`);
    },
    /** The same lights in several rooms, said once. */
    addLightsTo(rooms: DesignRoom[], n: NewLights): boolean {
      const from = done.length, had = now;
      const any = rooms.map((r) => this.addLights(room(r.id)!, n)).some(Boolean), did = done.slice(from);
      if (did.length < 3) return any;
      const f = FIXTURES[n.fixture], lit = rooms.map((r) => lightsIn(now, r).filter((l) => l.fixture === n.fixture && !had.lights?.some((h) => h.id === l.id && h.roomId === l.roomId)).length).filter(Boolean), k = lightsIn(now, rooms[0]!).find((l) => l.fixture === n.fixture)?.kelvin ?? n.kelvin ?? f.kelvin;
      done = [...done.slice(0, from), `Added ${f.plural} (${kelvinName(k)}, ${k.toLocaleString("en-IN")} K) in ${did.length} rooms, ${lit.reduce((s, x) => s + x, 0)} in all.`];
      return any;
    },
    /** Warmer, cooler, brighter or dimmer. When none of the rooms has lights, they get the usual downlights in that colour. */
    tuneLights(rooms: DesignRoom[], to: { kelvin?: number; brightness?: number; by?: number }, fixture: LightFixture | null = null): boolean {
      const has = rooms.filter((r) => lightsIn(now, r).some((l) => !fixture || l.fixture === fixture));
      if (!has.length && fixture) return refuse(`There are no ${FIXTURES[fixture].plural} in ${andList(rooms)} yet. You can ask me to add some.`);
      // A colour asked for the whole home reaches every room; brighter or dimmer only means the lights there are.
      const bare = to.by !== undefined && has.length ? [] : rooms.filter((r) => !lightsIn(now, r).length);
      let any = bare.length && !fixture ? this.addLightsTo(bare, { fixture: "DOWNLIGHT", kelvin: to.kelvin, brightness: to.brightness ?? (to.by ? Math.min(1, Math.max(0.1, 0.7 + to.by)) : undefined) }) : false;
      const added = done.length, same: DesignRoom[] = [];
      for (const r of has) {
        const had = lightsIn(now, r), some = had.filter((l) => !fixture || l.fixture === fixture);
        const next = had.map((l) => (some.includes(l) ? { ...l, kelvin: to.kelvin ?? l.kelvin, brightness: Math.round(Math.min(1, Math.max(0.1, (to.brightness ?? l.brightness) + (to.by ?? 0))) * 100) / 100 } : l));
        if (JSON.stringify(next) === JSON.stringify(had)) { same.push(r); continue; }
        const l = next.find((x) => some.some((s) => s.id === x.id))!;
        any = apply([{ op: "setLights", roomId: r.id, lights: next }], `Lights in ${r.name}: ${kelvinName(l.kelvin)}, ${l.kelvin.toLocaleString("en-IN")} K, ${Math.round(l.brightness * 100)}% bright.`) || any;
      }
      if (!any && same.length) return refuse(`The lights in ${andList(same)} are already ${to.by ? (to.by > 0 ? "at their brightest" : "at their dimmest") : "like that"}.`);
      if (done.length - added > 2) done = [...done.slice(0, added), `Lights in ${done.length - added} rooms are now ${to.kelvin ? `${kelvinName(to.kelvin)}, ${to.kelvin.toLocaleString("en-IN")} K` : (to.by ?? 0) > 0 ? "brighter" : to.by ? "dimmer" : "set as you asked"}.`];
      return any;
    },
    removeLights(rooms: DesignRoom[], fixture: LightFixture | null = null): boolean {
      const gone = (l: LightPoint) => !fixture || l.fixture === fixture, change = rooms.filter((r) => lightsIn(now, r).some(gone)), what = fixture ? FIXTURES[fixture].plural : "lights";
      if (!change.length) return refuse(`There are no ${what} in ${orList(rooms)} to remove.`);
      return apply(change.map((r) => ({ op: "setLights", roomId: r.id, lights: lightsIn(now, r).filter((l) => !gone(l)) })), `Removed the ${what} in ${andList(change)}.`);
    },
    /** Puts a room against one side of another, or against the first side with space. */
    placeRoom(r: DesignRoom, other: DesignRoom, side: Wall | null): boolean {
      if (r.id === other.id) return refuse(`Tell me which room ${r.name} is next to.`);
      const is = sharedWall(other, r)?.wall;
      if (is && (!side || side === is)) return refuse(`${r.name} is already ${SIDE_TEXT[is]} ${other.name}.`);
      let blocker: DesignRoom | null = null;
      for (const s of side ? [side] : (["E", "S", "W", "N"] as const)) {
        const to = besideOps(now, r, other, s);
        if (!("ops" in to)) blocker ??= to.blockedBy;
        else if (apply(to.ops, `Put ${r.name} ${SIDE_TEXT[s]} ${other.name}.`)) return true;
      }
      return refuse(`${r.name} does not fit ${side ? SIDE_TEXT[side] : "next to"} ${other.name}${blocker ? `: ${blocker.name} is there` : ""}. Move that room first, or turn ${r.name}.`);
    },
    /** To a place on the plan (dragging, or "300 mm left"). Rooms that are not joined up yet make way. */
    moveRoomTo(r: DesignRoom, x: number, y: number): boolean {
      const to = moveRoomOps(now, r.id, x, y);
      if ("blockedBy" in to) return refuse(`${r.name} cannot go there: ${to.blockedBy.name} is in the way.`);
      const joined = apply(to.ops, "") && now.rooms.find((o) => o.id !== r.id && sharedWall(room(r.id)!, o));
      if (joined === false) return refuse(`${r.name} cannot go there.`);
      done.pop();
      done.push(joined ? `Moved ${r.name} next to ${joined.name}.` : `Moved ${r.name} on the plan.`);
      return true;
    },
    turnRoom(r: DesignRoom): boolean {
      const turned = applyDesignPatch(now, [{ op: "turnRoom", id: r.id }]).data;
      const dx = r.width - r.depth, dy = r.depth - r.width;
      for (const [x, y] of [[r.x, r.y], [r.x + dx, r.y], [r.x, r.y + dy], [r.x + dx, r.y + dy]] as const) {
        const to = moveRoomOps(turned, r.id, x, y);
        if ("ops" in to && apply([{ op: "turnRoom", id: r.id }, ...to.ops], `Turned ${r.name} a quarter turn, with everything in it.`)) return true;
      }
      return refuse(`${r.name} cannot turn where it is: the rooms around it are in the way.`);
    },
    /**
     * A door, window or opening: between two rooms, or on a wall of one. Furniture in front of it moves, because where a
     * real door is does not depend on the sofa. Asks when the wall is not clear.
     */
    addOpening(n: NewOpening, r: DesignRoom, on: { other?: DesignRoom; wall?: Wall | null }): boolean {
      const spec = OPENING_SPEC[n.kind], name = n.name ?? spec.name;
      let wall = on.wall ?? null, spans: { from: number; to: number }[], where: string;
      if (on.other) {
        const s = sharedWall(r, on.other);
        if (!s) return refuse(`${r.name} and ${on.other.name} do not touch on the plan, so there is no wall for a ${name}. Tell me which side of ${on.other.name} ${r.name} is on first.`);
        ({ wall } = s);
        spans = [s];
        where = `between ${r.name} and ${on.other.name}`;
      } else {
        const outside = WALLS.filter((w) => wallParts(now, r, w).outer.some((p) => p.to - p.from >= spec.min));
        if (!wall && outside.length === 1) wall = outside[0]!;
        if (!wall) return refuse(outside.length ? `Which wall of ${r.name} is the ${name} on: ${outside.map((w) => WALL_NAMES[w]).join(", ").replace(/, ([^,]*)$/, " or $1")}, as drawn on the plan?` : `${r.name} has no outside wall for a ${name}.`);
        const parts = wallParts(now, r, wall);
        if (n.kind === "WINDOW" && !parts.outer.length) return refuse(`The ${WALL_NAMES[wall]} wall of ${r.name} is shared with ${parts.shared[0]!.room.name}, so a window there would look into it.`);
        // One neighbour and nothing else on this wall: the door leads there.
        spans = parts.outer.length ? parts.outer : parts.shared;
        where = `on the ${WALL_NAMES[wall]} wall of ${r.name}`;
      }
      const longest = Math.max(0, ...spans.map((s) => s.to - s.from));
      const usual = n.kind === "DOOR" && [r, on.other].some((x) => x?.type === "BATHROOM") ? 750 : spec.width;
      const width = n.width ?? Math.min(usual, Math.max(spec.min, Math.floor((longest - 100) / 50) * 50));
      const spot = openingSpot(now, { id: newId(n.kind), room: r, wall, kind: n.kind, width }, spans);
      if (!spot || !apply([{ op: "addOpening", opening: spot }], `Added ${one(name)} (${mmText(width)} wide) ${where}.`)) return refuse(`There is no space for ${one(name)} ${mmText(width)} wide ${where}.`);
      for (const i of itemsInTheWay(now, spot)) {
        const to = findSpot(now, room(i.roomId)!, i), what = `${lower(i.name)} in ${room(i.roomId)!.name}`;
        if (!to || itemsInTheWay({ ...now, items: [to] }, spot).length || !apply([{ op: "updateItem", id: i.id, set: { x: to.x, y: to.y, rotation: to.rotation } }], `Moved ${what} so the ${name} stays clear.`)) notes.push(`The ${what} stands in front of the new ${name}, and there is no other place for it.`);
      }
      return true;
    },
    /** Removes one door or window; asks when more than one could be meant. */
    removeOpening(kind: OpeningKind | null, among: DesignRoom[], wall: Wall | null, name: string): boolean {
      const on = (o: DesignOpening, r: DesignRoom) => {
        const l = openingLine(o, room(o.roomId)!);
        return (wall ? [wall] : WALLS).some((w) => sharedLength(l, wallLine(r, w)) > 1);
      };
      const found = now.openings.filter((o) => (kind === null || o.kind === kind) && among.every((r) => on(o, r)) && (name !== MAIN_DOOR || !now.rooms.some((r) => r.id !== o.roomId && on(o, r))));
      const where = among.map((r) => r.name).join(" and ") || "the design";
      if (!found.length) return refuse(`There is no ${name} ${wall ? `on the ${WALL_NAMES[wall]} wall of` : "in"} ${where}.`);
      if (found.length > 1) return refuse(`Which ${name}: ${found.map((o) => `the one on the ${WALL_NAMES[o.wall]} wall of ${room(o.roomId)!.name}`).join(", or ")}?`);
      return apply([{ op: "removeOpening", id: found[0]!.id }], `Removed the ${name} on the ${WALL_NAMES[found[0]!.wall]} wall of ${room(found[0]!.roomId)!.name}.`);
    },
    /** All or nothing: when `f` fails, everything it did is undone; its reasons stay in `notes`. */
    together,
  };
}
