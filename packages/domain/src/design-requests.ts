/**
 * Design Studio chat, the rules path (SSOT 137.3–137.5): turns simple requests in plain words ("make the sofa bigger",
 * "add a desk to bedroom 2", "darker wood") into a patch that already passes the geometry checks. No AI is involved, and
 * the apps say so. It stays when AI is connected: simple edits are free and instant, everything else goes to the model.
 *
 * Rules, in short:
 * - Never guess. If two wardrobes could be meant, ask which one. If a part was not understood, say so and quote it.
 * - A negative ("don't move the bed") is never read as an instruction to do it.
 * - Each part of a request is applied only if the design still passes checkDesign; the others still go through.
 * - Pure function: the same request on the same design gives the same result.
 */
import {
  applyDesignPatch,
  checkDesign,
  DESIGN_LIMITS,
  footprint,
  frontZone,
  ITEM_TYPES,
  ROTATIONS,
  type DesignData,
  type DesignItem,
  type DesignPatchOp,
  type DesignRoom,
  type DesignStyle,
  type ItemType,
  type Rotation,
  type RoomType,
} from "./design.ts";

/* ---------- Styles the rules know. Customer finishes: the platform palette does not apply to them. ---------- */

export type StylePalette = { floor: string; tile: string; wood: string; fabric: string; stone: string };
export type StylePreset = DesignStyle & { id: string; words: RegExp; palette: StylePalette };
export const STYLE_PRESETS: StylePreset[] = [
  { id: "walnut", name: "Warm walnut", notes: "Walnut floor and joinery, deep green fabric, warm lights.", words: /\b(walnut|dark(er)? (wood|finish|colou?rs?|tones?)|classic)\b/i, palette: { floor: "#6E4A33", tile: "#9EA3A3", wood: "#8A5E42", fabric: "#4F5B54", stone: "#2F3236" } },
  { id: "white", name: "Bright minimal", notes: "Pale ash floor, white joinery, blue-grey fabric, neutral lights.", words: /\b(white|ash|minimal(ist)?|bright(er)?|scandinavian|scandi|light(er)? (wood|finish|colou?rs?|tones?))\b/i, palette: { floor: "#D8D4CC", tile: "#D4D8DA", wood: "#ECE8E1", fabric: "#A9B4BE", stone: "#5B6066" } },
  { id: "oak", name: "Calm light oak", notes: "Light oak floor and joinery, soft grey fabric, warm lights.", words: /\b(oak|calm|modern|japandi|natural wood)\b/i, palette: { floor: "#C9A27A", tile: "#BFC3C6", wood: "#DDBF97", fabric: "#8E9AA6", stone: "#3D3F43" } },
];
/** Shown until a style is chosen. */
export const NEUTRAL_PALETTE: StylePalette = { floor: "#3F434A", tile: "#4A4F57", wood: "#8B919B", fabric: "#6B7280", stone: "#2A2D33" };
export const paletteFor = (style: DesignStyle | null): StylePalette => STYLE_PRESETS.find((p) => p.name === style?.name)?.palette ?? NEUTRAL_PALETTE;

/* ---------- Words for items and rooms. Order matters: the most specific first. ---------- */

const ITEM_WORDS: [ItemType, RegExp][] = [
  ["COFFEE_TABLE", /\b(coffee|centre|center) tables?\b/i],
  ["DINING_TABLE", /\bdining (table|set)s?\b/i],
  ["NIGHTSTAND", /\b(bed ?side (table|unit)s?|night ?stands?)\b/i],
  ["DESK", /\b(study (desk|table)|work (desk|table)|desk|workstation)s?\b/i],
  ["TV_UNIT", /\b(tv|television)( (unit|cabinet|stand))?\b/i],
  ["KITCHEN_COUNTER", /\b(kitchen )?(counter|platform|worktop)s?\b/i],
  ["WASHING_MACHINE", /\bwash(ing machine|er)s?\b/i],
  ["BASIN", /\b(wash ?basin|basin|sink)s?\b/i],
  ["ARMCHAIR", /\b(arm ?chair|lounge chair|recliner)s?\b/i],
  ["BED_KING", /\bking([- ]size)? beds?\b/i],
  ["BED_QUEEN", /\bqueen([- ]size)? beds?\b/i],
  ["BED_SINGLE", /\bsingle beds?\b/i],
  ["BOOKSHELF", /\b(book ?(shelf|shelves|case)|shelves|shelf)\b/i],
  ["WARDROBE", /\b(wardrobe|almirah|cupboard|closet)s?\b/i],
  ["STORAGE", /\b(storage( (unit|cabinet))?|shoe (rack|cabinet)|cabinet|sideboard|chest of drawers|dresser)s?\b/i],
  ["FRIDGE", /\b(fridge|refrigerator)s?\b/i],
  ["SOFA", /\b(sofa|couch|settee)s?\b/i],
  ["TOILET", /\b(toilet|commode)s?\b/i],
  ["SHOWER", /\bshowers?( area)?\b/i],
  ["BATHTUB", /\b(bath ?tub|tub)s?\b/i],
  ["CHAIR", /\bchairs?\b/i],
  ["PLANT", /\bplants?\b/i],
  ["RUG", /\b(rug|carpet)s?\b/i],
];
const BED = /\bbeds?\b/i;
const BEDS: ItemType[] = ["BED_KING", "BED_QUEEN", "BED_SINGLE"];

const ROOM_WORDS: [RoomType, RegExp][] = [
  ["BATHROOM", /\b(bath ?rooms?|bath|washroom)\b/i],
  ["BEDROOM", /\bbed ?rooms?\b/i],
  ["LIVING", /\b(living|hall|drawing)( room)?\b/i],
  ["KITCHEN", /\bkitchen\b/i],
  ["UTILITY", /\b(utility|wash(ing)? area)\b/i],
  ["BALCONY", /\bbalcony\b/i],
  ["PASSAGE", /\b(passage|corridor)\b/i],
  ["STUDY", /\b(study room|home office)\b/i],
  ["POOJA", /\b(pooja|puja|prayer)( room)?\b/i],
  ["DINING", /\bdining (room|area)\b/i],
];

/** Where an item goes when the request names no room, best first. */
const HOME_ROOMS: Partial<Record<ItemType, RoomType[]>> = {
  DESK: ["STUDY", "BEDROOM", "LIVING"], WARDROBE: ["BEDROOM"], NIGHTSTAND: ["BEDROOM"], BED_KING: ["BEDROOM"], BED_QUEEN: ["BEDROOM"], BED_SINGLE: ["BEDROOM"],
  FRIDGE: ["KITCHEN"], KITCHEN_COUNTER: ["KITCHEN"], WASHING_MACHINE: ["UTILITY", "BALCONY", "BATHROOM", "KITCHEN"], DINING_TABLE: ["DINING", "LIVING"],
  TOILET: ["BATHROOM"], BASIN: ["BATHROOM"], SHOWER: ["BATHROOM"], BATHTUB: ["BATHROOM"], STORAGE: ["LIVING", "PASSAGE", "BEDROOM"],
};
const ANY_ROOM: RoomType[] = ["LIVING", "BEDROOM", "OTHER"];

/* ---------- Finding a free spot ---------- */

const STEP = 100;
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

/**
 * The first place in the room where the item fits: back to a wall, clear of doors, with nobody's door space blocked;
 * then the same with door space or a covered window ignored. `avoid` is a place not to choose again.
 */
export function findSpot(data: DesignData, room: DesignRoom, item: DesignItem, avoid?: { x: number; y: number }): DesignItem | null {
  const others = data.items.filter((i) => i.roomId === room.id && i.id !== item.id);
  const local = (i: DesignItem): DesignData => ({ rooms: [room], openings: [], items: [...others, i], style: null });
  const blockedBefore = checkDesign({ rooms: [room], openings: [], items: others, style: null }, { base: data }).warnings.filter((w) => w.code === "front-clearance").length;
  const doors = openingZones(data, false);
  // Tall items should not stand in front of a window.
  const windows = item.height > 1000 ? openingZones(data, true) : [];
  const overlay = "overlay" in ITEM_TYPES[item.type];
  const candidates: DesignItem[] = [];
  const add = (rotation: Rotation, x: number, y: number) => candidates.push({ ...item, roomId: room.id, rotation, x: Math.round(x), y: Math.round(y) });
  if (overlay) {
    const f = footprint({ ...item, rotation: 0 });
    add(0, room.x + (room.width - f.w) / 2, room.y + (room.depth - f.h) / 2);
  }
  for (const rotation of ROTATIONS) {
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
      const free = overlay || (z.x >= room.x && z.y >= room.y && z.x + z.w <= room.x + room.width && z.y + z.h <= room.y + room.depth);
      if (free && !windows.some(on)) return c;
    }
    fallback ??= c;
  }
  return fallback;
}

/* ---------- Reading a request ---------- */

const ADD = /\b(add|put|place|include|need|want|get me|give me|fit|with (?:an?|more|extra|two|three|\d))\b/i;
const REMOVE = /\b(remove|delete|take out|take away|get rid of|drop)\b/i;
const SWAP = /\b(?:replace|swap|change|exchange)\b(.+?)\b(?:with|for|to|into)\b(.+)/i;
const BIGGER = /\b(big(ger)?|larger?|wider|longer|increase|extend)\b/i;
const SMALLER = /\b(small(er)?|compact|narrower|shorter|reduce|slimmer)\b/i;
const MOVE = /\b(move|shift|slide|push|bring|keep .* away)\b/i;
const TURN = /\b(rotate|turn|spin)\b/i;
const KEEP = /\b(keep|already (have|own)|we (have|own)|reuse|existing)\b/i;
const NEGATIVE = /\b(don'?t|do not|never|not|without|no)\b/i;
const VERBS = "add|put|place|include|remove|delete|take|get rid|replace|swap|change|exchange|make|move|shift|slide|push|bring|rotate|turn|spin|keep|try|use|don'?t|do not|we (?:have|own)|i (?:have|own|want|need)";
const SIZE = /(\d+(?:\.\d+)?)\s*(mm|cm|met(?:re|er)s?|m|ft|feet|foot|inch(?:es)?|in)\b/i;

function mmIn(text: string): number | null {
  const m = SIZE.exec(text);
  if (!m) return null;
  const n = Number(m[1]), u = m[2]!.toLowerCase();
  const f = u === "mm" ? 1 : u === "cm" ? 10 : u.startsWith("m") ? 1000 : u.startsWith("f") ? 304.8 : 25.4;
  return Math.round(n * f);
}

/** Named surfaces have no finish of their own in a design yet, so "white walls" must not restyle the whole home. */
const SURFACE = /\b(walls?|ceilings?|curtains?|doors?|windows?|paint)\b/i;
const EACH = /\b(both|each|every|all)\b/i;
const COUNTS = ["one", "two", "three", "four", "five", "six"];

/** Every item named in the text, with where it is; "coffee table" is one mention, not also "table". */
function mentions(text: string): { start: number; end: number }[] {
  let rest = text;
  const found: { start: number; end: number }[] = [];
  for (const re of [...ITEM_WORDS.map(([, w]) => w), BED, /\btables?\b/i]) {
    for (let m = re.exec(rest); m; m = re.exec(rest)) {
      found.push({ start: m.index, end: m.index + m[0].length });
      rest = rest.slice(0, m.index) + "#".repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** "Remove the sofa and the TV" → one part per item, when the items are a plain list. */
function perItem(part: string): string[] {
  const m = mentions(part);
  const listed = m.length > 1 && m.slice(1).every((x, i) => /^\s*(,|and|,\s*and|&|\+)\s*((an?|the|our|my|one|two|three|four|five|six|\d|some|new|small|big)\s+)*$/i.test(part.slice(m[i]!.end, x.start)));
  if (!listed || SWAP.test(part)) return [part];
  const head = part.slice(0, m[0]!.start), tail = part.slice(m.at(-1)!.end);
  return m.map((x, i) => (i === 0 ? head : `${head.replace(/\b(an?|the|our|my|one|two|three|four|five|six|\d)\s+$/i, "")}${part.slice(m[i - 1]!.end, x.start).replace(/^[\s,&+]*(and\b)?\s*/i, "")}`) + part.slice(x.start, x.end) + tail);
}

/**
 * Bounded length and single spaces (line breaks kept), done without patterns that can backtrack: the readers below may
 * then assume one space between words, so odd input with thousands of spaces costs nothing.
 */
function tidy(text: string): string {
  return text.slice(0, DESIGN_LIMITS.requestChars).split("\n").map((l) => l.split(/[^\S\n]/).filter(Boolean).join(" ")).join("\n");
}

/** Sentences, then parts joined by "and", "then" or a comma when a new instruction starts. */
function parts(text: string): string[] {
  const joiner = new RegExp(`\\s*(?:,|\\band\\b|\\bthen\\b|\\balso\\b)\\s*(?:(?:and|then|also|please)\\s+)*(?=(?:${VERBS})\\b)`, "i");
  return text
    .split(/[;\n!?]+|\.(?=\s|$)/)
    .flatMap((s) => s.split(joiner))
    .flatMap((s) => (SWAP.test(s) ? [s] : s.split(/,?\s+(?=with (?:an?|more|extra|two|three|\d)\b)/i)))
    .flatMap(perItem)
    .map((s) => s.trim())
    .filter((s) => /[a-z0-9]/i.test(s));
}

export type DesignRequestResult = {
  /** Checked steps to save as one new version; empty when nothing could be done. */
  ops: DesignPatchOp[];
  /** What changed, one plain sentence each. */
  done: string[];
  /** Questions and reasons: understood, but not done. */
  notes: string[];
  /** The parts that were not understood, quoted as written. */
  notUnderstood: string[];
};

const size = (mm: number) => `${mm.toLocaleString("en-IN")} mm`;
const a = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${lower(name)}`;
const lower = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** selectedId: the item the customer clicked on, so "it" and "this" have a meaning. */
export function readDesignRequest(data: DesignData, text: string, opts: { selectedId?: string | null } = {}): DesignRequestResult {
  let now = data;
  const out: DesignRequestResult = { ops: [], done: [], notes: [], notUnderstood: [] };
  const roomName = (id: string) => now.rooms.find((r) => r.id === id)?.name ?? "the room";

  const apply = (ops: DesignPatchOp[], done: string): boolean => {
    const next = applyDesignPatch(now, ops);
    if (next.problems.length || checkDesign(next.data, { base: now }).errors.length || out.ops.length + ops.length > DESIGN_LIMITS.patchOps) return false;
    now = next.data;
    out.ops.push(...ops);
    out.done.push(done);
    return true;
  };

  /** Rooms named in the text: by their own name first ("bedroom 2"), then by kind ("the bedroom"). */
  const roomsIn = (t: string): DesignRoom[] => {
    const s = t.toLowerCase();
    const full = now.rooms.filter((r) => s.includes(r.name.toLowerCase()));
    if (full.length) return full.filter((r) => !full.some((o) => o !== r && o.name.length > r.name.length && o.name.toLowerCase().includes(r.name.toLowerCase())));
    if (/\bmaster\b/i.test(t)) {
      const wantsBath = /\bbath|washroom/i.test(t);
      const m = now.rooms.filter((r) => /master/i.test(r.name) && (r.type === "BATHROOM") === wantsBath);
      if (m.length) return m;
    }
    for (const [type, re] of ROOM_WORDS) if (re.test(t)) return now.rooms.filter((r) => r.type === type);
    return [];
  };
  const typeIn = (t: string): ItemType[] => {
    for (const [type, re] of ITEM_WORDS) if (re.test(t)) return [type];
    if (BED.test(t)) return BEDS;
    if (/\btables?\b/i.test(t)) return ["DINING_TABLE", "COFFEE_TABLE", "DESK"];
    return [];
  };

  type Pick = { item: DesignItem } | { ask: string } | null;
  const itemIn = (t: string): Pick => {
    const named = now.items.filter((i) => t.toLowerCase().includes(i.name.toLowerCase()));
    const types = typeIn(t);
    let found = named.length ? named : now.items.filter((i) => types.includes(i.type));
    if (!types.length && !named.length) {
      const sel = now.items.find((i) => i.id === opts.selectedId);
      return sel && /\b(it|this|that|selected)\b/i.test(t) ? { item: sel } : null;
    }
    if (!found.length) return { ask: `There is no ${lower(ITEM_TYPES[types[0]!].name)} in this design yet. You can ask me to add one.` };
    if (found.length > 1) {
      const sel = found.find((i) => i.id === opts.selectedId);
      if (sel) return { item: sel };
      const rooms = roomsIn(t);
      if (rooms.length) found = found.filter((i) => rooms.some((r) => r.id === i.roomId));
      if (!found.length) return { ask: `There is no ${lower(ITEM_TYPES[types[0] ?? "OTHER"].name)} in ${rooms.map((r) => r.name).join(" or ")}.` };
    }
    if (found.length > 1) return { ask: `Which ${lower(found[0]!.name)} do you mean: ${found.map((i) => roomName(i.roomId)).join(" or ")}? You can also click it on the plan.` };
    return { item: found[0]! };
  };

  const newId = (type: ItemType) => {
    const base = type.toLowerCase().replace(/_/g, "-");
    let n = 1;
    while ([...now.items, ...now.rooms, ...now.openings].some((x) => x.id === `${base}-${n}`)) n++;
    return `${base}-${n}`;
  };

  const addItem = (types: ItemType[], t: string, prefer?: DesignRoom): boolean => {
    const type = types.length > 1 ? (types === BEDS ? "BED_QUEEN" : types[0]!) : types[0]!;
    const spec = ITEM_TYPES[type];
    const named = roomsIn(t);
    const homes = HOME_ROOMS[type] ?? ANY_ROOM;
    const rooms = named.length ? named : prefer ? [prefer] : homes.flatMap((h) => now.rooms.filter((r) => r.type === h));
    if (!rooms.length) {
      out.notes.push(`Tell me which room the ${lower(spec.name)} should go in.`);
      return false;
    }
    const width = mmIn(t) ?? spec.width;
    const place = (room: DesignRoom) => {
      const spot = findSpot(now, room, { id: newId(type), roomId: room.id, type, name: spec.name, x: 0, y: 0, width, depth: spec.depth, height: spec.height, rotation: 0, status: "PROPOSED", finish: null });
      return spot !== null && apply([{ op: "addItem", item: spot }], `Added ${a(spec.name)} (${size(width)} wide) in ${room.name}.`);
    };
    const noFit = (where: DesignRoom[], what = a(spec.name)) => out.notes.push(`${what.charAt(0).toUpperCase()}${what.slice(1)} ${size(width)} wide does not fit in ${where.map((r) => r.name).join(" or ")} with what is there now.`);
    if (named.length > 1 && EACH.test(t)) {
      const failed = named.filter((r) => !place(r));
      if (failed.length) noFit(failed);
      return failed.length < named.length;
    }
    // "two plants", "2 plants"; a plural without a number means a pair ("bedside tables").
    const m = mentions(t)[0];
    const before = m ? (/\b(\d|one|two|three|four|five|six|pair of|couple of)\s+(?:\w+\s+)?$/i.exec(t.slice(0, m.start))?.[1]?.toLowerCase() ?? null) : null;
    const plural = m ? /[^s]s$/i.test(t.slice(m.start, m.end)) : false;
    const count = before === null ? (plural ? 2 : 1) : Math.min(6, Number(before) || COUNTS.indexOf(before) + 1 || 2);
    let added = 0;
    const saidBefore = out.done.length;
    while (added < count && rooms.some(place)) added++;
    // Said once: "Added 2 plants (450 mm wide) in Living and dining."
    const said = out.done.slice(saidBefore);
    if (added > 1 && new Set(said).size === 1) {
      const plural = /(shelf)$/.test(spec.name) ? spec.name.replace(/shelf$/, "shelves") : /(sh)$/.test(spec.name) ? `${spec.name}es` : `${spec.name}s`;
      out.done.splice(saidBefore, said.length, said[0]!.replace(`Added ${a(spec.name)} (`, `Added ${added} ${lower(plural)} (`));
    }
    if (added < count) noFit(rooms, added ? `another ${lower(spec.name)}` : undefined);
    return added > 0;
  };

  const resize = (item: DesignItem, width: number) => {
    const room = now.rooms.find((r) => r.id === item.roomId)!;
    if (width === item.width) return;
    const set = { width };
    const what = `${item.name} in ${room.name} is now ${size(width)} wide (was ${size(item.width)}).`;
    // In place first, growing evenly to both sides, then to either side; then any free spot in the room.
    const grow = width - item.width, along = item.rotation === 0 || item.rotation === 180 ? "x" : "y";
    for (const back of [grow / 2, 0, grow]) if (apply([{ op: "updateItem", id: item.id, set: { ...set, [along]: Math.round(item[along] - back) } }], what)) return;
    const spot = findSpot(now, room, { ...item, width });
    if (spot && apply([{ op: "updateItem", id: item.id, set: { ...set, x: spot.x, y: spot.y, rotation: spot.rotation } }], `${what} I moved it to a wall where it fits.`)) return;
    out.notes.push(`${item.name} at ${size(width)} wide does not fit in ${room.name}, so it stays at ${size(item.width)}.`);
  };

  const move = (item: DesignItem, t: string) => {
    const room = now.rooms.find((r) => r.id === item.roomId)!;
    const target = roomsIn(t).filter((r) => r.id !== room.id);
    // "to bedroom 2" is a place to go; "in bedroom 2" only says which item.
    if (target.length && /\b(to|into)\b/i.test(t)) {
      for (const r of target) {
        const spot = findSpot(now, r, item);
        if (spot && apply([{ op: "updateItem", id: item.id, set: { roomId: r.id, x: spot.x, y: spot.y, rotation: spot.rotation } }], `Moved ${lower(item.name)} to ${r.name}.`)) return;
      }
      out.notes.push(`${item.name} does not fit in ${target.map((r) => r.name).join(" or ")} with what is there now.`);
      return;
    }
    const dir = /\bleft\b/i.test(t) ? [-1, 0, "left"] as const : /\bright\b/i.test(t) ? [1, 0, "right"] as const : /\b(up|back)\b/i.test(t) ? [0, -1, "up"] as const : /\b(down|forward)\b/i.test(t) ? [0, 1, "down"] as const : null;
    if (dir) {
      const by = mmIn(t) ?? 300;
      if (!apply([{ op: "updateItem", id: item.id, set: { x: item.x + dir[0] * by, y: item.y + dir[1] * by } }], `Moved ${lower(item.name)} ${size(by)} ${dir[2]} on the plan.`))
        out.notes.push(`${item.name} cannot move ${size(by)} ${dir[2]}: a wall or another item is in the way.`);
      return;
    }
    const spot = findSpot(now, room, item, { x: item.x, y: item.y });
    if (!spot || !apply([{ op: "updateItem", id: item.id, set: { x: spot.x, y: spot.y, rotation: spot.rotation } }], `Moved ${lower(item.name)} to another place in ${room.name}.`))
      out.notes.push(`There is no other free place for ${lower(item.name)} in ${room.name}.`);
  };

  const turn = (item: DesignItem) => {
    const room = now.rooms.find((r) => r.id === item.roomId)!;
    const rotation = ((item.rotation + 90) % 360) as Rotation;
    const a = footprint(item), b = footprint({ ...item, rotation });
    const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(Math.max(v, lo), hi));
    // Around its middle, kept inside the room.
    const x = clamp(a.x + (a.w - b.w) / 2, room.x, room.x + room.width - b.w), y = clamp(a.y + (a.h - b.h) / 2, room.y, room.y + room.depth - b.h);
    if (!apply([{ op: "updateItem", id: item.id, set: { rotation, x, y } }], `Turned ${lower(item.name)} a quarter turn.`))
      out.notes.push(`${item.name} cannot turn where it is: there is not enough space around it.`);
  };

  const withItem = (t: string, f: (i: DesignItem) => void): boolean => {
    const p = itemIn(t);
    if (!p) return false;
    if ("ask" in p) out.notes.push(p.ask);
    else f(p.item);
    return true;
  };
  const setStyle = (t: string): boolean => {
    const p = STYLE_PRESETS.find((s) => s.words.test(t));
    // "A white sofa" or "white walls" is about one thing, not the whole home's style.
    if (!p || typeIn(t).length || SURFACE.test(t)) return false;
    if (now.style?.name === p.name) out.notes.push(`The design already uses ${p.name}.`);
    else apply([{ op: "setStyle", style: { name: p.name, notes: p.notes } }], `Style set to ${p.name}: ${lower(p.notes)}`);
    return true;
  };

  for (const t of parts(tidy(text))) {
    const swap = SWAP.exec(t);
    let ok = false;
    if (NEGATIVE.test(t)) ok = false;
    else if (swap && typeIn(swap[1]!).length && typeIn(swap[2]!).length) {
      ok = withItem(t.slice(0, t.indexOf(swap[2]!)), (old) => {
        const before = { now, ops: [...out.ops], done: [...out.done] };
        const room = now.rooms.find((r) => r.id === old.roomId)!;
        if (!apply([{ op: "removeItem", id: old.id }], `Removed ${lower(old.name)} from ${room.name}.`) || !addItem(typeIn(swap[2]!), swap[2]!, room)) {
          // Nothing half-done: the old item comes back when the new one does not fit.
          now = before.now;
          out.ops = before.ops;
          out.done = before.done;
        }
      });
    } else if (REMOVE.test(t)) ok = withItem(t, (i) => void apply([{ op: "removeItem", id: i.id }], `Removed ${lower(i.name)} from ${roomName(i.roomId)}.`));
    else if (TURN.test(t)) ok = withItem(t, turn);
    else if (MOVE.test(t)) ok = withItem(t, (i) => move(i, t));
    else if (KEEP.test(t) && typeIn(t).length)
      ok = withItem(t, (i) => {
        if (i.status === "EXISTING") out.notes.push(`${i.name} is already marked as yours.`);
        else apply([{ op: "updateItem", id: i.id, set: { status: "EXISTING" } }], `Marked ${lower(i.name)} as yours, so it stays. Tell me its width if it is not ${size(i.width)}.`);
      });
    else if (ADD.test(t) && typeIn(t).length && !BIGGER.test(t) && !SMALLER.test(t)) {
      addItem(typeIn(t), t);
      ok = true;
    } else if ((BIGGER.test(t) || SMALLER.test(t) || SIZE.test(t)) && (typeIn(t).length || /\b(it|this|that)\b/i.test(t)))
      ok = withItem(t, (i) => {
        const mm = mmIn(t), sign = SMALLER.test(t) ? -1 : 1;
        const by = mm !== null && /\bby\b/i.test(t);
        const width = mm !== null && !by ? mm : i.width + sign * (by ? mm! : Math.max(100, Math.round((i.width * 0.1) / 50) * 50));
        if (width < 200 || width > DESIGN_LIMITS.itemMm) out.notes.push(`${i.name} can be between 200 mm and ${size(DESIGN_LIMITS.itemMm)} wide.`);
        else resize(i, width);
      });
    if (!ok && !NEGATIVE.test(t)) ok = setStyle(t);
    const quoted = t.length > 120 ? `${t.slice(0, 117)}…` : t;
    if (!ok && !out.notUnderstood.includes(quoted)) out.notUnderstood.push(quoted);
  }
  return out;
}

/* ---------- The first message ---------- */

export type DesignBrief = { title: string; templateId: string; templateNote: string | null; result: DesignRequestResult };

/** Reads a first brief ("A calm 2BHK in light oak…"): picks the starting plan and applies what the rules understand. */
export function readDesignBrief(message: string, dataFor: (templateId: string) => DesignData): DesignBrief {
  const text = tidy(message);
  const m = /\b(\d)[ -]?(bhk|bed ?rooms?)\b/i.exec(text) ?? /\b(one|two|three|four|five)[- ](bhk|bed ?rooms?)\b/i.exec(text);
  const beds = m ? (Number(m[1]) || ["one", "two", "three", "four", "five"].indexOf(m[1]!.toLowerCase()) + 1) : null;
  const single = beds === null && /\b(my|a|one|this|the|our) (small |big |large )?(room|bed ?room|living room|study)\b/i.test(text);
  const templateId = beds === 1 ? "1bhk" : beds ? "2bhk" : single ? "room" : "2bhk";
  const templateNote =
    beds && beds > 2 ? `I can start from 1BHK and 2BHK plans today, so this begins as a 2BHK, not a ${beds}BHK.` : beds === null && !single ? "You did not say how big the home is, so this starts from a 2BHK plan." : null;
  const firstLine = text.trim().split(/[.\n!?]/)[0]!.trim();
  const title = (firstLine || "New design").slice(0, 60).trim();
  // The words that chose the plan are used up; what is left is the request.
  const rest = m ? text.replace(m[0], "home") : text;
  return { title, templateId, templateNote, result: readDesignRequest(dataFor(templateId), rest) };
}
