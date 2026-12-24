/**
 * AI Designer (SSOT 137): a design is structured data, not a picture. Rooms, openings and items are rectangles on one
 * plan in millimetres, so sizes and areas are exact and checkable, a change touches only what was asked, and costs
 * and parts lists can come straight from the data (SSOT 137.4).
 *
 * Rules, in short:
 * - Customers have full creative freedom (SSOT 137.2). Nothing here judges style; checks are about geometry only.
 * - Errors (bad sizes, items outside their room, overlaps) stop a version from being saved, whether the change came
 *   from a person or from AI (SSOT 137.5: keep the previous version and say why). Warnings (door space, unmeasured
 *   rooms) are shown and never block.
 * - "Measured by the inspector" can only come from the platform, never from an edit (SSOT 137.6).
 * - Every design is labelled Conceptual; unmeasured designs are also labelled Approximate (SSOT 137.2).
 * - Pure functions: the API, the Studio and the apps compute the same result.
 *
 * Plan coordinates: x grows to the right, y grows downwards (as drawn on screen). An item's rotation is clockwise in
 * quarter turns; at 0 its front faces +y. Rotated 90 or 270 degrees, its width and depth swap on the plan.
 */
import { LIGHT_LIMITS, LIGHT_NOTE, lightProblem } from "./design-lights.ts";
import { fitProblem, refit } from "./design-modules.ts";
import { finishProblem } from "./design-surfaces.ts";

export const DESIGN_RULES_VERSION = "design-rules-2026-12-21";

/** Limits that keep a design file small enough to send to an AI model whole (SSOT 137.5: compact context). */
export const DESIGN_LIMITS = { rooms: 40, items: 400, openings: 200, roomMm: 30_000, itemMm: 8_000, planMm: 200_000, titleChars: 80, patchOps: 60, requestChars: 2000 } as const;

export const ROOM_TYPES = ["LIVING", "DINING", "KITCHEN", "BEDROOM", "BATHROOM", "UTILITY", "BALCONY", "PASSAGE", "STUDY", "POOJA", "STORE", "OTHER"] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

/** Best first (SSOT 137.6). INSPECTOR is set by the platform from an inspection, never by an edit. */
export const MEASUREMENT_SOURCES = ["INSPECTOR", "SCAN", "MANUAL", "ESTIMATED"] as const;
export type MeasurementSource = (typeof MEASUREMENT_SOURCES)[number];

export const measurementLabel: Record<MeasurementSource, string> = {
  INSPECTOR: "Measured by the inspector",
  SCAN: "Scanned on a phone",
  MANUAL: "Measured by you",
  ESTIMATED: "Estimated · confirm on site",
};

export type ItemSpec = { name: string; width: number; depth: number; height: number; frontClearance: number; overlay?: boolean; hangs?: boolean };

/** Item kinds the Studio knows, with typical sizes in mm. frontClearance: space needed in front (doors, drawers, sitting). overlay: shares its floor with other items (rugs under them, a TV above). hangs: on the wall, see hangingHeight(). */
export const ITEM_TYPES = {
  SOFA: { name: "Sofa", width: 2200, depth: 900, height: 800, frontClearance: 0 },
  ARMCHAIR: { name: "Armchair", width: 850, depth: 850, height: 800, frontClearance: 0 },
  COFFEE_TABLE: { name: "Coffee table", width: 1200, depth: 600, height: 400, frontClearance: 0 },
  TV_UNIT: { name: "TV unit", width: 1800, depth: 400, height: 450, frontClearance: 0 },
  TV: { name: "TV", width: 1230, depth: 60, height: 710, frontClearance: 0, overlay: true, hangs: true },
  DINING_TABLE: { name: "Dining table", width: 1400, depth: 900, height: 750, frontClearance: 0 },
  CHAIR: { name: "Chair", width: 450, depth: 500, height: 850, frontClearance: 0 },
  BED_KING: { name: "King bed", width: 1800, depth: 2000, height: 450, frontClearance: 0 },
  BED_QUEEN: { name: "Queen bed", width: 1500, depth: 2000, height: 450, frontClearance: 0 },
  BED_SINGLE: { name: "Single bed", width: 900, depth: 1900, height: 450, frontClearance: 0 },
  NIGHTSTAND: { name: "Bedside table", width: 450, depth: 400, height: 500, frontClearance: 0 },
  WARDROBE: { name: "Wardrobe", width: 1200, depth: 600, height: 2100, frontClearance: 600 },
  DESK: { name: "Desk", width: 1200, depth: 600, height: 750, frontClearance: 0 },
  BOOKSHELF: { name: "Bookshelf", width: 900, depth: 350, height: 1800, frontClearance: 0 },
  STORAGE: { name: "Storage unit", width: 900, depth: 450, height: 900, frontClearance: 0 },
  KITCHEN_COUNTER: { name: "Kitchen counter", width: 2000, depth: 600, height: 860, frontClearance: 900 },
  FRIDGE: { name: "Refrigerator", width: 650, depth: 700, height: 1800, frontClearance: 600 },
  WASHING_MACHINE: { name: "Washing machine", width: 600, depth: 600, height: 850, frontClearance: 600 },
  TOILET: { name: "Toilet", width: 400, depth: 650, height: 800, frontClearance: 500 },
  BASIN: { name: "Wash basin", width: 600, depth: 450, height: 850, frontClearance: 500 },
  SHOWER: { name: "Shower area", width: 1000, depth: 1000, height: 2100, frontClearance: 0 },
  BATHTUB: { name: "Bathtub", width: 1600, depth: 750, height: 550, frontClearance: 0 },
  PLANT: { name: "Plant", width: 450, depth: 450, height: 1200, frontClearance: 0 },
  RUG: { name: "Rug", width: 2000, depth: 1400, height: 10, frontClearance: 0, overlay: true },
  OTHER: { name: "Item", width: 600, depth: 600, height: 600, frontClearance: 0 },
} as const satisfies Record<string, ItemSpec>;
export type ItemType = keyof typeof ITEM_TYPES;
export const ITEM_TYPE_KEYS = Object.keys(ITEM_TYPES) as ItemType[];

/** What covers a floor or the walls of a room; design-surfaces.ts knows the kinds. Left out: the usual one for the kind. */
export type SurfaceFinish = { finishId: string; /** #RRGGBB: main, second, grout. */ colours?: string[]; /** Width of one tile or plank. */ sizeMm?: number; /** 0 matt to 1 polished. */ shine?: number };
export const SURFACE_PARTS = ["floor", "walls"] as const;
export type SurfacePart = (typeof SURFACE_PARTS)[number];
export const LIGHT_FIXTURES = ["DOWNLIGHT", "PENDANT", "STRIP", "WALL", "FLOOR_LAMP"] as const;
export type LightFixture = (typeof LIGHT_FIXTURES)[number];
/** SSOT 137.11 LightingPoint. A STRIP runs around the whole ceiling; its x and y are the middle of the room. */
export type LightPoint = { id: string; roomId: string; kind: "AMBIENT" | "TASK" | "ACCENT"; fixture: LightFixture; x: number; y: number; heightMm: number; kelvin: number; /** 0 to 1. */ brightness: number };
export type DesignRoom = { /** Only what the customer chose; surfaceOf() gives the rest. */ surfaces?: { floor?: SurfaceFinish; walls?: SurfaceFinish }; id: string; name: string; type: RoomType; x: number; y: number; width: number; depth: number; ceilingHeight: number | null; measurement: MeasurementSource };
export const OPENING_KINDS = ["DOOR", "WINDOW", "OPENING"] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number];
export const WALLS = ["N", "E", "S", "W"] as const;
export type Wall = (typeof WALLS)[number];
/** An opening on one wall of a room; offset is measured from the wall's left end (N, S: from x; E, W: from y). */
export type DesignOpening = { id: string; roomId: string; kind: OpeningKind; wall: Wall; offset: number; width: number };
export const ROTATIONS = [0, 90, 180, 270] as const;
export type Rotation = (typeof ROTATIONS)[number];
/** EXISTING: the customer already owns it (keep it); PROPOSED: suggested in this design. */
/** One part of a wardrobe or kitchen run (SSOT 137.11 Module). */
export type ModuleType = "HANGING" | "LONG" | "SHELVES" | "INNER_DRAWERS" | "CUPBOARD" | "DRAWERS" | "SINK" | "HOB" | "FILLER";
export type FitModule = { type: ModuleType; width: number };
/** What is inside a wardrobe or kitchen counter; `above` is a wardrobe's loft or a kitchen's wall cabinets. See design-modules.ts. */
export type Fit = { modules: FitModule[]; front: "HINGED" | "SLIDING"; above: boolean };
export type DesignItem = { /** Only once the customer changed what is inside; otherwise fitOf() proposes it. */ fit?: Fit; id: string; roomId: string; type: ItemType; name: string; x: number; y: number; width: number; depth: number; height: number; rotation: Rotation; status: "EXISTING" | "PROPOSED"; finish: string | null; /** A real product the customer chose (catalog.ts). Its size is the item's; a change of size, kind or finish lets it go. */ product?: { id: string; variantId: string } };
/** The customer's finishes, as #RRGGBB, to draw the design with. The platform's own palette does not apply to them. */
export type StylePalette = { floor: string; tile: string; wood: string; fabric: string; stone: string };
export type DesignStyle = { name: string; notes: string; palette?: StylePalette | null };
export type DesignData = {
  rooms: DesignRoom[];
  openings: DesignOpening[];
  items: DesignItem[];
  style: DesignStyle | null;
  /**
   * Only for rooms that came from an inspection, which records sizes but not how rooms connect. SIDE_BY_SIDE: not all
   * joined up yet, so this is not a floor plan. BY_OWNER: joined up by the owner. Worked out from the rooms, never sent.
   */
  layout?: "SIDE_BY_SIDE" | "BY_OWNER";
  /**
   * The side of the plan that faces north, once the owner says so; absent until then. The letters of a Wall are sides of
   * the drawing (N is its top), not compass directions: compassSide() goes from one to the other.
   */
  north?: Wall;
  /** Only lights the customer asked for. How a room could look, never an electrical plan (design-lights.ts). */
  lights?: LightPoint[];
};

/** SSOT 137.10. Only CONCEPT is used until professional review, quotes and execution are built. */
export const DESIGN_STATUSES = ["CONCEPT", "PROFESSIONALLY_REVIEWED", "APPROVED_FOR_QUOTE", "QUOTED", "ORDERED", "IN_EXECUTION", "COMPLETED", "COMPLETION_VERIFIED", "WARRANTY"] as const;
export type DesignStatus = (typeof DESIGN_STATUSES)[number];
/** PROMPT: asked in chat, done by the fixed rules. AI: asked in chat, proposed by a model and checked by the rules. */
export type VersionSource = "TEMPLATE" | "MANUAL" | "PROMPT" | "AI";

export type Design = {
  id: string;
  ownerId: string;
  title: string;
  status: DesignStatus;
  /** Set only when the owner chose to use their property's report, with the time they agreed (SSOT 137.7, DPDP). */
  link: { propertyId: string; consentAt: string } | null;
  latestVersion: number;
  createdAt: string;
  updatedAt: string;
  /** DELETED by the owner or ERASED with the account: plan data is cleared from every version. */
  state: "ACTIVE" | "DELETED" | "ERASED";
};

export type DesignVersion = {
  designId: string;
  ownerId: string;
  version: number;
  data: DesignData | null;
  source: VersionSource;
  /** What changed, in a sentence, for the version list. */
  summary: string;
  /** The customer's own words when the change was asked for in chat; cleared with the plan. */
  request: string | null;
  createdBy: string;
  createdAt: string;
};

export type DesignProblem = { code: string; message: string; ids: string[] };
export type DesignCheck = { errors: DesignProblem[]; warnings: DesignProblem[] };

/* ---------- Geometry ---------- */

type Rect = { x: number; y: number; w: number; h: number };
const EPS = 1; // mm: touching edges are not overlaps
export const footprint = (i: Pick<DesignItem, "x" | "y" | "width" | "depth" | "rotation">): Rect =>
  i.rotation === 90 || i.rotation === 270 ? { x: i.x, y: i.y, w: i.depth, h: i.width } : { x: i.x, y: i.y, w: i.width, h: i.depth };
const roomRect = (r: DesignRoom): Rect => ({ x: r.x, y: r.y, w: r.width, h: r.depth });
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
const inside = (a: Rect, b: Rect) => a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS;

/** Under a hanging item: what is lower than this fits below it. */
const UNDER_HANGING = 900;
export const hangs = (type: ItemType) => "hangs" in (ITEM_TYPES[type] ?? {});
/** How high above the floor an item starts, in mm: 0 unless it hangs on the wall. A TV hangs just above the unit below it. */
export function hangingHeight(data: Pick<DesignData, "items">, i: DesignItem): number {
  if (!hangs(i.type)) return 0;
  const f = footprint(i), below = data.items.filter((o) => o.roomId === i.roomId && !("overlay" in ITEM_TYPES[o.type]) && o.height <= UNDER_HANGING && overlaps(f, footprint(o)));
  return Math.max(Math.round(Math.max(500, 1100 - i.height / 2)), ...below.map((o) => o.height + 120));
}

/** The space in front of an item, by its rotation (0: +y, 90: −x, 180: −y, 270: +x). */
export function frontZone(i: DesignItem, depth: number): Rect {
  const f = footprint(i);
  switch (i.rotation) {
    case 0: return { x: f.x, y: f.y + f.h, w: f.w, h: depth };
    case 90: return { x: f.x - depth, y: f.y, w: depth, h: f.h };
    case 180: return { x: f.x, y: f.y - depth, w: f.w, h: depth };
    default: return { x: f.x + f.w, y: f.y, w: depth, h: f.h };
  }
}

/* ---------- Walls ---------- */

/** One wall as a line on the plan: at `at`, from `from` to `to` (x along N and S, y along E and W). */
export type WallLine = { across: "x" | "y"; at: number; from: number; to: number };
export function wallLine(r: DesignRoom, wall: Wall): WallLine {
  return wall === "N" || wall === "S"
    ? { across: "x", at: wall === "N" ? r.y : r.y + r.depth, from: r.x, to: r.x + r.width }
    : { across: "y", at: wall === "W" ? r.x : r.x + r.width, from: r.y, to: r.y + r.depth };
}
export function openingLine(o: DesignOpening, r: DesignRoom): WallLine {
  const l = wallLine(r, o.wall);
  return { ...l, from: l.from + o.offset, to: l.from + o.offset + o.width };
}
/** The length two lines share, when they lie on each other. */
export const sharedLength = (a: WallLine, b: WallLine) => (a.across === b.across && Math.abs(a.at - b.at) <= EPS ? Math.min(a.to, b.to) - Math.max(a.from, b.from) : 0);
const OPPOSITE: Record<Wall, Wall> = { N: "S", S: "N", E: "W", W: "E" };
/** The wall of `a` that `b` stands against, and the part they share; null when they do not touch. */
export function sharedWall(a: DesignRoom, b: DesignRoom): { wall: Wall; from: number; to: number } | null {
  for (const wall of WALLS) {
    const la = wallLine(a, wall), lb = wallLine(b, OPPOSITE[wall]);
    if (sharedLength(la, lb) > EPS) return { wall, from: Math.max(la.from, lb.from), to: Math.min(la.to, lb.to) };
  }
  return null;
}
/** The side of the plan that faces a compass direction, when north is known. */
export const compassSide = (direction: Wall, north: Wall): Wall => WALLS[(WALLS.indexOf(direction) + WALLS.indexOf(north)) % 4]!;
/** Rooms joined by shared walls, as groups. */
export function roomGroups(rooms: readonly DesignRoom[]): DesignRoom[][] {
  const left = new Set(rooms), groups: DesignRoom[][] = [];
  for (const first of rooms) {
    if (!left.delete(first)) continue;
    const group = [first];
    for (const r of group) for (const o of [...left]) if (sharedWall(r, o)) { left.delete(o); group.push(o); }
    groups.push(group);
  }
  return groups;
}
/** How an inspected home is laid out now (see DesignData.layout). */
export const layoutOf = (rooms: readonly DesignRoom[]): NonNullable<DesignData["layout"]> => (rooms.length > 1 && roomGroups(rooms).length === 1 ? "BY_OWNER" : "SIDE_BY_SIDE");
/** Doors, openings and windows on any of the room's walls, including those that belong to the room next door. */
export const openingsAt = (data: Pick<DesignData, "rooms" | "openings">, room: DesignRoom): DesignOpening[] =>
  data.openings.filter((o) => {
    const r = data.rooms.find((x) => x.id === o.roomId);
    return r && (r.id === room.id || WALLS.some((w) => sharedLength(openingLine(o, r), wallLine(room, w)) > EPS));
  });

export const roomAreaM2 = (r: Pick<DesignRoom, "width" | "depth">) => (r.width * r.depth) / 1_000_000;

/* ---------- Checks ---------- */

const posInt = (n: number, max: number) => Number.isFinite(n) && n > 0 && n <= max;
const coord = (n: number) => Number.isFinite(n) && Math.abs(n) <= DESIGN_LIMITS.planMm;

/**
 * Geometry checks for one version. carpetAreaM2: when known (a linked property), the rooms may not add up to more.
 * Pass the version it was made from as `base`, so a room's inspector measurement cannot be edited or invented.
 */
/** Two kitchen runs at a corner: standing room in front of one always reaches the other. */
const roundCorner = (a: DesignItem, b: DesignItem) => a.type === "KITCHEN_COUNTER" && b.type === "KITCHEN_COUNTER" && (a.rotation + b.rotation) % 180 !== 0;

export function checkDesign(data: DesignData, opts: { base?: DesignData | null; carpetAreaM2?: number | null } = {}): DesignCheck {
  const errors: DesignProblem[] = [];
  const warnings: DesignProblem[] = [];
  const err = (code: string, message: string, ...ids: string[]) => errors.push({ code, message, ids });
  const warn = (code: string, message: string, ...ids: string[]) => warnings.push({ code, message, ids });
  const L = DESIGN_LIMITS;

  if (data.rooms.length > L.rooms) err("too-many-rooms", `A design can have up to ${L.rooms} rooms.`);
  if (data.items.length > L.items) err("too-many-items", `A design can have up to ${L.items} items.`);
  if (data.openings.length > L.openings) err("too-many-openings", `A design can have up to ${L.openings} doors and windows.`);

  const seen = new Set<string>();
  for (const x of [...data.rooms, ...data.openings, ...data.items, ...(data.lights ?? [])]) {
    if (seen.has(x.id)) err("duplicate-id", `Two parts of the design share the id ${x.id}.`, x.id);
    seen.add(x.id);
  }

  const rooms = new Map(data.rooms.map((r) => [r.id, r]));
  for (const r of data.rooms) {
    if (!r.name.trim()) err("room-name", "Every room needs a name.", r.id);
    if (!posInt(r.width, L.roomMm) || !posInt(r.depth, L.roomMm)) err("room-size", `${r.name || "A room"} needs a size between 1 mm and ${L.roomMm / 1000} m.`, r.id);
    if (!coord(r.x) || !coord(r.y)) err("room-position", `${r.name || "A room"} is placed outside the plan.`, r.id);
    if (r.ceilingHeight !== null && !posInt(r.ceilingHeight, 10_000)) err("ceiling-height", `${r.name}: the ceiling height must be between 1 mm and 10 m.`, r.id);
    for (const part of SURFACE_PARTS) { const f = r.surfaces?.[part], why = f && finishProblem(f, part, r.name); if (why) err("finish", why, r.id); }
  }
  for (let i = 0; i < data.rooms.length; i++)
    for (let j = i + 1; j < data.rooms.length; j++) {
      const a = data.rooms[i]!, b = data.rooms[j]!;
      if (overlaps(roomRect(a), roomRect(b))) err("room-overlap", `${a.name} and ${b.name} overlap.`, a.id, b.id);
    }

  // Inspector measurements come only from the platform: an edit may not add one or change a measured
  // room's size. Where the room sits on the plan, and which way round, is not measured, so it may move and turn.
  const baseRooms = new Map((opts.base?.rooms ?? []).map((r) => [r.id, r]));
  for (const r of data.rooms) {
    if (r.measurement !== "INSPECTOR") continue;
    const b = baseRooms.get(r.id);
    if (!b || b.measurement !== "INSPECTOR" || !(b.width === r.width && b.depth === r.depth) && !(b.width === r.depth && b.depth === r.width) || b.ceilingHeight !== r.ceilingHeight)
      err("measurement-source", `${r.name}: only the platform can mark a room as measured by the inspector. Choose “Measured by you” or “Estimated”.`, r.id);
  }

  for (const o of data.openings) {
    const r = rooms.get(o.roomId);
    if (!r) { err("unknown-room", "A door or window belongs to a room that is not in the design.", o.id); continue; }
    const len = o.wall === "N" || o.wall === "S" ? r.width : r.depth;
    if (!posInt(o.width, L.roomMm) || !Number.isFinite(o.offset) || o.offset < 0 || o.offset + o.width > len + EPS) err("opening-outside-wall", `A ${o.kind.toLowerCase()} in ${r.name} does not fit on its wall.`, o.id);
  }

  const lights = data.lights ?? [];
  if (lights.length > LIGHT_LIMITS.all) err("too-many-lights", `A design can have up to ${LIGHT_LIMITS.all} lights.`);
  for (const l of lights) {
    const r = rooms.get(l.roomId), why = r ? lightProblem(l, r) : "A light belongs to a room that is not in the design.";
    if (why) err("light", why, l.id);
  }
  for (const r of data.rooms) if (lights.filter((l) => l.roomId === r.id).length > LIGHT_LIMITS.perRoom) err("too-many-lights", `${r.name} can have up to ${LIGHT_LIMITS.perRoom} lights.`, r.id);

  const solid: { item: DesignItem; rect: Rect }[] = [];
  for (const i of data.items) {
    const r = rooms.get(i.roomId);
    const label = i.name || ITEM_TYPES[i.type]?.name || "An item";
    if (!ITEM_TYPES[i.type]) err("item-type", `${label} has an unknown type.`, i.id);
    if (!r) { err("unknown-room", `${label} belongs to a room that is not in the design.`, i.id); continue; }
    if (!posInt(i.width, L.itemMm) || !posInt(i.depth, L.itemMm) || !posInt(i.height, L.itemMm)) { err("item-size", `${label} needs a size between 1 mm and ${L.itemMm / 1000} m.`, i.id); continue; }
    if (!(ROTATIONS as readonly number[]).includes(i.rotation)) { err("item-rotation", `${label} can only turn in quarter turns.`, i.id); continue; }
    const inner = fitProblem(i, r);
    if (inner) err("fit", inner, i.id);
    const f = footprint(i);
    if (!inside(f, roomRect(r))) err("outside-room", `${label} goes past the walls of ${r.name}.`, i.id);
    if (r.ceilingHeight !== null && i.height > r.ceilingHeight + EPS) err("too-tall", `${label} (${i.height} mm) is taller than the ceiling of ${r.name} (${r.ceilingHeight} mm).`, i.id);
    if (!ITEM_TYPES[i.type] || !("overlay" in ITEM_TYPES[i.type])) solid.push({ item: i, rect: f });
  }
  for (let a = 0; a < solid.length; a++)
    for (let b = a + 1; b < solid.length; b++) {
      const A = solid[a]!, B = solid[b]!;
      if (A.item.roomId === B.item.roomId && overlaps(A.rect, B.rect)) err("item-overlap", `${A.item.name} overlaps ${B.item.name}.`, A.item.id, B.item.id);
    }

  // What hangs on a wall may be above low furniture, not behind something tall or another TV.
  const hung = data.items.filter((i) => hangs(i.type) && rooms.has(i.roomId));
  hung.forEach((h, n) => {
    const other = solid.find((s) => s.item.roomId === h.roomId && s.item.height > UNDER_HANGING && overlaps(footprint(h), s.rect))?.item ?? hung.slice(n + 1).find((o) => o.roomId === h.roomId && overlaps(footprint(h), footprint(o)));
    if (other) err("item-overlap", `${h.name} overlaps ${other.name}.`, h.id, other.id);
    const top = rooms.get(h.roomId)!.ceilingHeight;
    if (top !== null && hangingHeight(data, h) + h.height > top) err("too-tall", `${h.name} does not fit under the ceiling of ${rooms.get(h.roomId)!.name}.`, h.id);
  });

  // Warnings: space in front of doors and drawers.
  for (const { item } of solid) {
    const need = ITEM_TYPES[item.type]?.frontClearance ?? 0;
    const r = rooms.get(item.roomId);
    if (!need || !r) continue;
    const z = frontZone(item, need);
    const blocked = !inside(z, roomRect(r)) || solid.some((s) => s.item !== item && s.item.roomId === item.roomId && overlaps(z, s.rect) && !roundCorner(item, s.item));
    if (blocked) warn("front-clearance", `${item.name} needs ${need} mm clear in front to open or use.`, item.id);
  }

  const total = data.rooms.reduce((s, r) => s + roomAreaM2(r), 0);
  if (opts.carpetAreaM2 && total > opts.carpetAreaM2 * 1.02) err("over-area", `The rooms add up to ${total.toFixed(1)} m², more than the ${opts.carpetAreaM2.toFixed(1)} m² carpet area.`);

  if (data.layout === "SIDE_BY_SIDE" && data.rooms.length > 1) warn("arrangement", "The rooms are not joined up yet. The inspection recorded their sizes, not how they connect or where doors and windows are.");
  if (data.layout === "BY_OWNER") {
    warn("arrangement", "You arranged these rooms. The inspector measured their sizes, not how they connect, so check the arrangement on site.");
    const shut = data.rooms.filter((r) => !openingsAt(data, r).some((o) => o.kind !== "WINDOW"));
    if (shut.length) warn("no-door", `No door yet: ${shut.map((r) => r.name).join(", ")}.`, ...shut.map((r) => r.id));
  }
  for (const o of data.openings) {
    const r = o.kind === "WINDOW" ? rooms.get(o.roomId) : undefined;
    const other = r && data.rooms.find((x) => x !== r && WALLS.some((w) => sharedLength(openingLine(o, r), wallLine(x, w)) > EPS));
    if (r && other) warn("window-inside", `The window in ${r.name} looks into ${other.name}.`, o.id);
  }

  if (lights.length) warn("lights", LIGHT_NOTE);

  const unmeasured = data.rooms.filter((r) => r.measurement === "ESTIMATED");
  if (unmeasured.length) warn("approximate", `${unmeasured.length === data.rooms.length ? "All rooms are" : `${unmeasured.length} room${unmeasured.length > 1 ? "s are" : " is"}`} estimated. Confirm sizes on site before ordering anything.`, ...unmeasured.map((r) => r.id));

  return { errors, warnings };
}

/* ---------- Labels and summary ---------- */

export type DesignLabel = "CONCEPTUAL" | "APPROXIMATE";
export const designLabelText: Record<DesignLabel, string> = {
  CONCEPTUAL: "Conceptual",
  APPROXIMATE: "Approximate — confirm on site before ordering",
};
/** SSOT 137.2: every design is conceptual; any room not measured by an inspector or a scan makes it approximate. */
export function designLabels(data: DesignData): DesignLabel[] {
  return data.rooms.some((r) => r.measurement === "MANUAL" || r.measurement === "ESTIMATED") || data.rooms.length === 0 ? ["CONCEPTUAL", "APPROXIMATE"] : ["CONCEPTUAL"];
}

export type DesignSummary = { rooms: number; areaM2: number; items: number; proposedItems: number };
export function designSummary(data: DesignData): DesignSummary {
  return {
    rooms: data.rooms.length,
    areaM2: Math.round(data.rooms.reduce((s, r) => s + roomAreaM2(r), 0) * 10) / 10,
    items: data.items.length,
    proposedItems: data.items.filter((i) => i.status === "PROPOSED").length,
  };
}

export function designTitleProblem(title: string): string | null {
  const t = title.trim();
  if (!t) return "Give the design a name.";
  if (t.length > DESIGN_LIMITS.titleChars) return `Keep the name under ${DESIGN_LIMITS.titleChars} characters.`;
  return null;
}

/* ---------- Patches: a change touches only what it names (SSOT 137.4) ---------- */

export type DesignPatchOp =
  | { op: "addRoom"; room: DesignRoom }
  | { op: "updateRoom"; id: string; set: Partial<Omit<DesignRoom, "id">> }
  | { op: "removeRoom"; id: string }
  /** Moves a room with everything in it; its doors and windows stay on their walls. */
  | { op: "moveRoom"; id: string; x: number; y: number }
  /** Turns a room a quarter turn clockwise about its top left corner, with its doors, windows and items. */
  | { op: "turnRoom"; id: string }
  | { op: "addOpening"; opening: DesignOpening }
  | { op: "removeOpening"; id: string }
  | { op: "addItem"; item: DesignItem }
  | { op: "updateItem"; id: string; set: Partial<Omit<DesignItem, "id">> }
  | { op: "removeItem"; id: string }
  | { op: "setStyle"; style: DesignStyle | null }
  | { op: "setNorth"; side: Wall | null }
  /** null: back to the style's own floor, or plain walls. */
  | { op: "setSurface"; roomId: string; part: SurfacePart; finish: SurfaceFinish | null }
  /** All the lights of one room at once, so a change to six downlights is one step. */
  | { op: "setLights"; roomId: string; lights: LightPoint[] };

/**
 * Applies a patch to a copy of the data. Unknown ids are problems, not silent no-ops, so a stale AI answer or a
 * double click never changes the wrong thing. Removing a room removes its doors, windows and items. Geometry is not
 * checked here: run checkDesign on the result.
 */
export function applyDesignPatch(data: DesignData, ops: readonly DesignPatchOp[]): { data: DesignData; problems: DesignProblem[] } {
  const problems: DesignProblem[] = [];
  if (ops.length > DESIGN_LIMITS.patchOps) return { data, problems: [{ code: "patch-too-large", message: `One change can have up to ${DESIGN_LIMITS.patchOps} steps.`, ids: [] }] };
  let rooms = [...data.rooms], openings = [...data.openings], items = [...data.items], style = data.style, north = data.north, lights = [...(data.lights ?? [])];
  const missing = (what: string, id: string) => problems.push({ code: "unknown-id", message: `There is no ${what} ${id} in this version.`, ids: [id] });
  for (const p of ops) {
    switch (p.op) {
      case "addRoom": rooms.push({ ...p.room }); break;
      case "updateRoom": { const i = rooms.findIndex((r) => r.id === p.id); if (i < 0) missing("room", p.id); else rooms[i] = { ...rooms[i]!, ...p.set, id: p.id }; break; }
      case "removeRoom": {
        if (!rooms.some((r) => r.id === p.id)) { missing("room", p.id); break; }
        rooms = rooms.filter((r) => r.id !== p.id); openings = openings.filter((o) => o.roomId !== p.id); items = items.filter((x) => x.roomId !== p.id); lights = lights.filter((l) => l.roomId !== p.id); break;
      }
      case "moveRoom": {
        const i = rooms.findIndex((r) => r.id === p.id), r = rooms[i];
        if (!r) { missing("room", p.id); break; }
        rooms[i] = { ...r, x: p.x, y: p.y };
        items = items.map((x) => (x.roomId === r.id ? { ...x, x: x.x + p.x - r.x, y: x.y + p.y - r.y } : x));
        lights = lights.map((l) => (l.roomId === r.id ? { ...l, x: l.x + p.x - r.x, y: l.y + p.y - r.y } : l)); break;
      }
      case "turnRoom": {
        const i = rooms.findIndex((r) => r.id === p.id), r = rooms[i];
        if (!r) { missing("room", p.id); break; }
        rooms[i] = { ...r, width: r.depth, depth: r.width };
        items = items.map((x) => { if (x.roomId !== r.id) return x; const f = footprint(x); return { ...x, x: r.x + r.depth - (x.y - r.y) - f.h, y: r.y + x.x - r.x, rotation: ((x.rotation + 90) % 360) as Rotation }; });
        lights = lights.map((l) => (l.roomId === r.id ? { ...l, x: r.x + r.depth - (l.y - r.y), y: r.y + l.x - r.x } : l));
        openings = openings.map((o) => (o.roomId !== r.id ? o : { ...o, wall: ({ N: "E", E: "S", S: "W", W: "N" } as const)[o.wall], offset: o.wall === "N" || o.wall === "S" ? o.offset : r.depth - o.offset - o.width })); break;
      }
      case "addOpening": openings.push({ ...p.opening }); break;
      case "removeOpening": if (!openings.some((o) => o.id === p.id)) missing("door or window", p.id); else openings = openings.filter((o) => o.id !== p.id); break;
      case "addItem": items.push({ ...p.item }); break;
      case "updateItem": { const i = items.findIndex((x) => x.id === p.id); if (i < 0) missing("item", p.id); else {
          const { fit, ...next } = { ...items[i]!, ...p.set, id: p.id }, was = items[i]!;
          if (next.product && !p.set.product && (["type", "width", "depth", "height", "finish"] as const).some((k) => next[k] !== was[k])) { delete next.product; if (!p.set.name) next.name = ITEM_TYPES[next.type].name; }
          // A new width keeps the choices inside and works out the sizes again.
          items[i] = fit && next.type === items[i]!.type ? { ...next, fit: p.set.fit ? fit : refit(fit, next.type, next.width) } : next;
        } break; }
      case "removeItem": if (!items.some((x) => x.id === p.id)) missing("item", p.id); else items = items.filter((x) => x.id !== p.id); break;
      case "setStyle": style = p.style ? { ...p.style } : null; break;
      case "setNorth": north = p.side ?? undefined; break;
      case "setSurface": {
        const i = rooms.findIndex((r) => r.id === p.roomId), r = rooms[i];
        if (!r) { missing("room", p.roomId); break; }
        // Only these two fields are ever written, whatever the request calls the part.
        const { surfaces, ...bare } = r, floor = p.part === "floor" ? p.finish : surfaces?.floor, walls = p.part === "walls" ? p.finish : surfaces?.walls;
        rooms[i] = floor || walls ? { ...bare, surfaces: { ...(floor ? { floor } : {}), ...(walls ? { walls } : {}) } } : bare; break;
      }
      case "setLights":
        if (!rooms.some((r) => r.id === p.roomId)) missing("room", p.roomId);
        else lights = [...lights.filter((l) => l.roomId !== p.roomId), ...p.lights.map((l) => ({ ...l, roomId: p.roomId }))];
        break;
    }
  }
  return { data: { ...(data.layout ? { layout: layoutOf(rooms) } : {}), ...(north ? { north } : {}), ...(lights.length ? { lights } : {}), rooms, openings, items, style }, problems };
}

/* ---------- Starting points (platform templates, SSOT 137.8) ---------- */

const opening = (id: string, roomId: string, kind: OpeningKind, wall: Wall, offset: number, width: number): DesignOpening => ({ id, roomId, kind, wall, offset, width });
const room = (id: string, name: string, type: RoomType, x: number, y: number, width: number, depth: number): DesignRoom => ({ id, name, type, x, y, width, depth, ceilingHeight: 2900, measurement: "ESTIMATED" });
const item = (id: string, roomId: string, type: ItemType, x: number, y: number, rotation: Rotation = 0, size: Partial<Pick<DesignItem, "width" | "depth" | "height" | "name">> = {}): DesignItem => {
  const s = ITEM_TYPES[type];
  return { id, roomId, type, name: size.name ?? s.name, x, y, width: size.width ?? s.width, depth: size.depth ?? s.depth, height: size.height ?? s.height, rotation, status: "PROPOSED", finish: null };
};

export type DesignTemplate = { id: string; name: string; description: string; data: DesignData };
export const DESIGN_TEMPLATES: DesignTemplate[] = [
  { id: "blank", name: "Blank plan", description: "An empty plan to draw your own rooms.", data: { rooms: [], openings: [], items: [], style: null } },
  {
    id: "room",
    name: "One room",
    description: "A 4 × 3.5 m room to furnish.",
    data: { rooms: [room("r1", "Room", "LIVING", 0, 0, 4000, 3500)], openings: [{ id: "o1", roomId: "r1", kind: "DOOR", wall: "S", offset: 400, width: 900 }], items: [], style: null },
  },
  {
    id: "1bhk",
    name: "1BHK",
    description: "Living, kitchen, one bedroom and a bath · about 41 m².",
    data: {
      rooms: [room("living", "Living and dining", "LIVING", 0, 0, 4200, 4200), room("kitchen", "Kitchen", "KITCHEN", 4200, 0, 2400, 2600), room("bath", "Bathroom", "BATHROOM", 4200, 2600, 2400, 1600), room("bed", "Bedroom", "BEDROOM", 0, 4200, 4200, 3400)],
      openings: [
        opening("d1", "living", "DOOR", "W", 600, 1000), opening("d2", "bed", "DOOR", "N", 3000, 900), opening("d-kitchen", "kitchen", "OPENING", "W", 1300, 900), opening("d-bath", "bath", "DOOR", "W", 300, 750),
        opening("w-living", "living", "WINDOW", "W", 2200, 1400), opening("w-kitchen", "kitchen", "WINDOW", "N", 700, 1000), opening("w-bath", "bath", "WINDOW", "E", 500, 600), opening("w-bed", "bed", "WINDOW", "S", 500, 1600),
      ],
      items: [item("sofa", "living", "SOFA", 600, 3100, 180), item("tv", "living", "TV_UNIT", 800, 150), item("qbed", "bed", "BED_QUEEN", 60, 5000, 270), item("wr", "bed", "WARDROBE", 2700, 7000, 180, { width: 1300 }), item("ctr", "kitchen", "KITCHEN_COUNTER", 4250, 0, 0, { width: 2300 })],
      style: null,
    },
  },
  {
    id: "2bhk",
    name: "2BHK",
    description: "Living and dining, kitchen, two bedrooms, two baths · about 80 m².",
    data: {
      rooms: [
        room("living", "Living and dining", "LIVING", 0, 0, 5600, 4600), room("kitchen", "Kitchen", "KITCHEN", 5600, 0, 2800, 3000), room("bath2", "Bathroom", "BATHROOM", 8400, 0, 1600, 3000),
        room("passage", "Passage", "PASSAGE", 5600, 3000, 4400, 1600), room("bed2", "Bedroom 2", "BEDROOM", 0, 4600, 4200, 3400), room("master", "Master bedroom", "BEDROOM", 4200, 4600, 4200, 3400), room("bath1", "Master bath", "BATHROOM", 8400, 4600, 1600, 3400),
      ],
      openings: [
        opening("d-main", "passage", "DOOR", "E", 400, 1000), opening("d-living", "living", "OPENING", "E", 3200, 1200), opening("d-kitchen", "kitchen", "DOOR", "S", 900, 900), opening("d-bath2", "bath2", "DOOR", "S", 500, 750),
        opening("d-bed2", "bed2", "DOOR", "N", 3000, 900), opening("d-master", "master", "DOOR", "N", 1800, 900), opening("d-bath1", "bath1", "DOOR", "W", 2300, 750),
        opening("w-living", "living", "WINDOW", "W", 1000, 2000), opening("w-kitchen", "kitchen", "WINDOW", "N", 700, 1200), opening("w-bath2", "bath2", "WINDOW", "E", 1000, 600),
        opening("w-bed2", "bed2", "WINDOW", "S", 600, 1600), opening("w-master", "master", "WINDOW", "S", 1000, 2000), opening("w-bath1", "bath1", "WINDOW", "E", 1000, 600),
      ],
      items: [
        item("sofa", "living", "SOFA", 800, 3400, 180), item("tv", "living", "TV_UNIT", 900, 150), item("dining", "living", "DINING_TABLE", 3700, 1300),
        item("counter", "kitchen", "KITCHEN_COUNTER", 5600, 0), item("fridge", "kitchen", "FRIDGE", 7700, 0),
        item("bed2bed", "bed2", "BED_QUEEN", 60, 5400, 270), item("bed2wr", "bed2", "WARDROBE", 2800, 7400, 180, { width: 1300 }),
        item("mbed", "master", "BED_KING", 4260, 5500, 270), item("mwr", "master", "WARDROBE", 7300, 4600, 0, { width: 1100 }),
      ],
      style: null,
    },
  },
];
export const templateById = (id: string) => DESIGN_TEMPLATES.find((t) => t.id === id) ?? null;
