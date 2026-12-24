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
import { atWall, fitOf, type KitchenShape } from "./design-modules.ts";
import { createDesignEditor, GOES_WITH, homeRooms, lower, MAIN_DOOR } from "./design-editor.ts";
import { finishIn, notDrawn } from "./design-finish.ts";
import { STYLE_PRESETS } from "./design-style.ts";
import { compassIn, MAIN_ROOM, ROOM_WORDS } from "./design-words.ts";
import { coloursIn, finishKind, FINISHES, WET_ROOMS, type FinishId } from "./design-surfaces.ts";
import { compassSide, DESIGN_LIMITS, ITEM_TYPES, openingsAt, WALLS, type DesignData, type DesignItem, type DesignOpening, type DesignPatchOp, type DesignRoom, type ItemType, type LightFixture, type ModuleType, type OpeningKind, type SurfaceFinish, type SurfacePart, type Wall } from "./design.ts";

export { finishColour, NEUTRAL_PALETTE, paletteFor, STYLE_PRESETS, type StylePreset } from "./design-style.ts";
export { compassIn, MAIN_ROOM, roomTypeOf, roomTypesIn } from "./design-words.ts";

/* ---------- Words for items and rooms. Order matters: the most specific first. ---------- */

const ITEM_WORDS: [ItemType, RegExp][] = [
  ["COFFEE_TABLE", /\b(coffee|centre|center) tables?\b/i],
  ["DINING_TABLE", /\bdining (table|set)s?\b/i],
  ["NIGHTSTAND", /\b(bed ?side (table|unit)s?|night ?stands?)\b/i],
  ["DESK", /\b(study (desk|table)|work (desk|table)|desk|workstation)s?\b/i],
  ["TV_UNIT", /\b(tv|television) (unit|cabinet|stand|console)s?\b/i],
  ["TV", /\b(smart )?(tv|television)s?\b/i],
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

/** The kinds of item a text names first; several when the word is a general one ("bed", "table"). */
export function itemTypesIn(t: string): ItemType[] {
  for (const [type, re] of ITEM_WORDS) if (re.test(t)) return [type];
  if (BED.test(t)) return BEDS;
  if (/\btables?\b/i.test(t)) return ["DINING_TABLE", "COFFEE_TABLE", "DESK"];
  return [];
}
/** Televisions are sold by their diagonal: "55 inch TV". The size of a usual 16:9 set, frame included. */
export function tvSize(t: string): { width: number; height: number } | null {
  const m = /\b(\d{2,3})(?: ?(?:-|–) ?| )?(?:inch(?:es)?\b|in\b|")/i.exec(t), n = m ? Number(m[1]) : 0;
  return n >= 19 && n <= 120 ? { width: Math.round((n * 22.14 + 12) / 10) * 10, height: Math.round((n * 12.45 + 25) / 10) * 10 } : null;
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
/** Where to put something, relative to something else: the fixed rules cannot follow it, so they must say so. */
const PLACED = /\b(near|beside|next to|close to|under|below|above|over|behind|against|facing|opposite|between|in front of|in the (?:corner|middle|cent(?:re|er))|by the|along|away from|so that|so there)\b.*$/i;
/** Words before an item that say which or how many, words that say nothing about its look, and words between it and its colour. */
const ARTICLES = ["a", "an", "the", "our", "my", "this", "that", "some", "both", "all", "every", "each", "another", "new", "one", "two", "three", "four", "five", "six", ...VERBS.split("|").filter((v) => /^[a-z]+$/.test(v)), "want", "need", "of"];
const ORDINARY = /^(\d+([.,]\d+)?(mm|cm|m|ft|feet|foot|inch|inches|in|")?|x|by|mm|cm|m|met(re|er)s?|ft|feet|foot|inch(es)?|in|wide|long|deep|high|tall|big|bigger|large|larger|small|smaller|compact|little|tiny|nice|good|beautiful|lovely|cos?zy|comfortable|comfy|simple|plain|modern|extra|more|free|please|also|and|pair|couple|size|sized|colou?r|colou?red|warm|kitchen|to|me|i|we|you|can|could|would|like|with|for|just|proper|smart|set|single|double|king|queen|study|dining|living)$/;
const LINKS = /^(in|of|with|to|into|is|are|be|should|must|made|look|looks|colou?r|colou?red|finish|fabric|cover|upholstery|front|fronts|shutters?|doors?|the|a|an|its|their|all|both|completely|fully|set|unit|and|but|also|size|sized|instead)$/;
const NEW_ONE = /\b(add|put|place|include|need|want|get me|give me|fit)\b.*?\b(an?|another|one|two|three|\d) (?:[\w-]+ ){0,3}?(small|compact|big|large|wide)\b/i;
const EACH = /\b(both|each|every|all)\b/i;
const COUNTS = ["one", "two", "three", "four", "five", "six"];

/* Rooms, doors and windows: where they are, said the way people say it. Left, right, top and bottom are as drawn. */
const OPENING = /\b(?:(main|front|entrance) )?(door ?way|door|window|opening)s?\b/i;
const SIDES: [Wall | null, RegExp][] = [
  ["W", /\b(?:(?:on|at|to|is|towards) )*(?:the )?left(?: hand)?(?: side)? of\b/i],
  ["E", /\b(?:(?:on|at|to|is|towards) )*(?:the )?right(?: hand)?(?: side)? of\b/i],
  ["N", /\b(?:(?:on|at|to|is) )*(?:the )?(?:top of|above|over)\b/i],
  ["S", /\b(?:(?:on|at|to|is) )*(?:the )?(?:bottom of|below|under|beneath)\b/i],
  [null, /\b(?:(?:is|right) )*(?:next to|beside|adjacent to|attached to|adjoining|touching|joined to|connected to)\b/i],
];
const WALL_WORDS: [Wall, RegExp][] = [["W", /\bleft\b/i], ["E", /\bright\b/i], ["N", /\b(top|upper)\b/i], ["S", /\b(bottom|lower)\b/i]];
const COMPASS = /\b(north|south|east|west)(ern|[- ]?facing)?\b/i;
const COMPASS_OF = /\b(?:(?:on|at|to|is|towards) )*(?:the )?(?:north|south|east|west)(?: side)? of\b/i;
/** Whether a door leads to another room rather than outside. */
const openingsAtOthers = (data: DesignData, o: DesignOpening) => data.rooms.some((r) => r.id !== o.roomId && openingsAt(data, r).some((x) => x.id === o.id));

/* Inside kitchens and wardrobes. */
const SHAPES: [KitchenShape, RegExp][] = [
  ["L", /\bl[- ]?shaped?\b/i], ["U", /\bu[- ]?shaped?\b/i], ["PARALLEL", /\b(parallel|galley)\b/i], ["ISLAND", /\bisland\b/i], ["STRAIGHT", /\b(straight|one[- ]wall|single[- ]wall)\b/i],
];
/** "Add a sliding wardrobe", not "add a loft to the wardrobe". */
const NEW_WARDROBE = /\b(add|include|need|want|put in) (?:(?:an?|one|two|new|big|small|large|sliding|hinged|white|matte) ){0,4}(wardrobe|almirah|cupboard|closet)s?\b/i;
const OVERHEAD = /\b(wall|overhead|upper|top) (cabinet|unit|cupboard)s?\b/i;
const INSIDE: [ModuleType, RegExp][] = [["LONG", /\b(long|full[- ]length) hanging\b/i], ["HANGING", /\bhanging\b/i], ["SHELVES", /\bshelves\b/i], ["INNER_DRAWERS", /\bdrawers?\b/i]];
const FINISH = /\b((?:off-white|white|black|gr[ae]y|blue|green|red|brown|beige|cream|oak|walnut|teak|ash) (?:matte?|glossy?|laminate|veneer|acrylic))\b/i;

/* Floors and walls (design-surfaces.ts). The most specific kind first. */
const SURFACE_KINDS: [FinishId, RegExp][] = [
  ["wood-herringbone", /\b(herring ?bone|chevron|parquet)\b/i], ["tile-metro", /\b(metro|subway|brick) tiles?\b/i], ["tile-hexagon", /\bhex(agon(al)?)?\b/i],
  ["tile-scale", /\b(fish ?scale|scallop(ed)?|mermaid)\b/i], ["tile-mosaic", /\bmosaic\b/i], ["tile-pattern", /\b(encaustic|patterned|moroccan|athangudi|cement|printed) tiles?\b/i],
  ["terrazzo", /\bterrazzo|mosaic chips\b/i], ["marble", /\b(marble|italian stone|makrana|statuario)\b/i], ["stone-ledge", /\b(stacked|ledge|cladding|rustic) ?(stone)?\b/i], ["stone", /\b(stone|granite|kota|slate|travertine|limestone)\b/i],
  ["tile-square", /\b(tiles?|vitrified|ceramic|porcelain)\b/i], ["wood-plank", /\b(wood(en)?|timber|planks?|laminate|parquet|oak|walnut|teak|wenge|maple|cherry|ash)\b/i], ["paint", /\b(paint(ed)?|emulsion|distemper)\b/i],
];
const FLOOR_WORD = /\bfloor(s|ing)?\b(?! lamp| light)/i;
const WALLS_WORD = /\bwalls?\b(?! ?(?:cabinet|unit|cupboard|light|lamp|shelf|shelves|sconce))/i;
const WHOLE_HOME = /\b(everywhere|whole (home|house|flat|apartment)|entire (home|house|flat|apartment)|all (the )?rooms|every room|each room)\b/i;
/** Tile sizes the way shops say them: "600 x 1200", "2x4 feet", "4 inch". Null when no size is named. */
function tileMm(text: string): number | null {
  const m = /\b(\d+(?:\.\d+)?) ?(?:x|×|by) ?(\d+(?:\.\d+)?) ?(mm|cm|ft|feet|foot|inch(?:es)?|in)?\b/i.exec(text);
  if (!m) return mmIn(text);
  const n = Math.min(Number(m[1]), Number(m[2])), unit = m[3]?.toLowerCase() ?? (n >= 50 ? "mm" : "ft");
  return mmIn(`${n} ${unit}`);
}

/* Lights (design-lights.ts). "Light oak" and "light grey" are colours, so the one word "light" needs more around it. */
const FIXTURE_WORDS: [LightFixture, RegExp][] = [
  ["FLOOR_LAMP", /\b(floor|standing|reading) ?lamps?\b|\blamps?\b/i], ["PENDANT", /\b(pendants?|chandeliers?|hanging (?:lights?|lamps?))\b/i],
  ["STRIP", /\b(cove|led|ceiling)? ?strips?( lights?| lighting)?\b|\bcove( lights?| lighting)?\b|\bprofile lights?\b/i], ["WALL", /\b(wall ?(?:lights?|lamps?)|sconces?)\b/i],
  ["DOWNLIGHT", /\b(down ?lights?|spot ?lights?|recessed lights?|ceiling lights?|cob lights?)\b/i],
];
const LIGHT_WORD = /\b(lights|lighting|lamps?|pendants?|chandeliers?|sconces?|down ?lights?|spot ?lights?|cove|(?:led|ceiling|strip) (?:strips?|lights?)|(?:hanging|wall|recessed|profile|cob|ceiling) lights?)\b|\b(?:a|the|one|another|more|warm|cool|soft|bright) light(?= (?:in|over|above|for|on|near|by|to|at)\b|$)/i;
/** "Warm" is a colour of light; "bright" how much. */
function kelvinIn(t: string): number | undefined {
  const k = /\b(\d{4}) ?k(elvin)?\b/i.exec(t);
  if (k) return Math.min(6500, Math.max(2200, Number(k[1])));
  if (/\b(very|extra|more) warm\b|\bwarmer\b|\bcandle/i.test(t)) return 2400;
  if (/\b(warm|yellow|co[sz]y|golden)\b/i.test(t)) return 2700;
  if (/\b(neutral|natural)\b/i.test(t)) return 4000;
  if (/\bday ?light\b/i.test(t)) return 6000;
  return /\b(cool(er)?|white|cold)\b/i.test(t) ? 5000 : undefined;
}

/** Prices come from the cost library, never from a chat reply. */
const PRICE = /\b(how much|costs?|prices?|budget|estimate)\b/i;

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

/** Between a piece and the piece that says where it goes: "chairs around the dining table". */
const BESIDE = /^ (?:at|around|round|to|for|by|near|beside|next to|on (?:each|either|both) sides? of|in front of|under) (?:(?:the|my|our) )?(?:[\w-]+ ){0,3}$/i;
/** "Remove the sofa and the TV" → one part per item, when the items are a plain list. */
function perItem(part: string): string[] {
  const m = mentions(part);
  // "A rug and a coffee table in front of the sofa": the sofa says where, for both.
  if (m.length > 2 && BESIDE.test(part.slice(m.at(-2)!.end, m.at(-1)!.start))) m.pop();
  const listed = m.length > 1 && m.slice(1).every((x, i) => /^\s*(,|and|,\s*and|&|\+)\s*((an?|the|our|my|one|two|three|four|five|six|\d|some|new|small|big)\s+)*(?:(?!in |with |to |of |for |on |at )[a-z-]+ ){0,3}$/i.test(part.slice(m[i]!.end, x.start)));
  if (!listed || SWAP.test(part)) return [part];
  // What describes the first item ("a red sofa") is not said of the next.
  const head = part.slice(0, m[0]!.start), verb = /^(.*?)\b(?:an?|the|our|my|one|two|three|four|five|six|\d) .*$/i.exec(head)?.[1] ?? head, tail = part.slice(m.at(-1)!.end);
  return m.map((x, i) => (i === 0 ? head : `${verb}${part.slice(m[i - 1]!.end, x.start).replace(/^[\s,&+]*(and\b)?\s*/i, "")}`) + part.slice(x.start, x.end) + tail);
}

/** "Make the sofa dark green and the bed blue" → one part per item, when each has its own colour. */
function perColour(part: string): string[] {
  const pieces = part.split(/,| and | & /i).filter((p) => p.trim());
  return pieces.length > 1 && !ADD.test(part) && !REMOVE.test(part) && !MOVE.test(part) && pieces.every((p) => mentions(p).length > 0 && finishIn(p)) ? pieces : [part];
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
  const joiner = new RegExp(`\\s*(?:,|\\band\\b|\\bthen\\b|\\balso\\b)\\s*(?:(?:and|then|also|please)\\s+)*(?=(?:${VERBS}|(?:(?:the|my|our) )?(?:\\w+ ){1,3}(?:is|goes)|an? (?:\\w+ )?(?:door|window|opening))\\b)`, "i");
  return text
    .split(/[;\n!?]+|\.(?=\s|$)/)
    .flatMap((s) => s.split(joiner))
    // "...in light oak with warm lights and white walls": what the home has is its own part.
    .flatMap((s) => s.split(/,? with (?![\w-]+ (?:[\w-]+ )?grout)(?=(?:[\w-]+ ){0,5}(?:lights|lighting|walls|floors?|flooring)\b)/i))
    .flatMap((s) => (SWAP.test(s) ? [s] : s.split(/,?\s+(?=with (?:an?|more|extra|two|three|\d)\b)/i)))
    .flatMap(perColour)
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
  /** Rooms, doors, windows and prices: only the rules answer about these, never an AI model. */
  rulesOnly: boolean;
};

/** What a reply says about the parts that were not done: questions, reasons, and words that were not understood. */
export function requestNotes(r: Pick<DesignRequestResult, "notes" | "notUnderstood">): string {
  const missed = r.notUnderstood.map((t) => `“${t}”`);
  return [...r.notes, ...(missed.length ? [`I could not do this yet: ${missed.join(", ")}.`] : [])].join("\n");
}

/** selectedId: the item the customer clicked on, so "it" and "this" have a meaning. */
export function readDesignRequest(data: DesignData, text: string, opts: { selectedId?: string | null } = {}): DesignRequestResult {
  const ed = createDesignEditor(data);
  const notUnderstood: string[] = [];
  const roomName = (id: string) => ed.room(id)?.name ?? "the room";

  /** "Master bathroom" as this design calls it ("Primary bathroom"), so it is never read as the other bathroom. */
  const ownNames = (t: string) =>
    t.replace(/\b(master|primary|main) (bath ?room|bath|washroom|bed ?room)\b/gi, (said, _main, kind: string) => {
      const m = ed.data.rooms.filter((r) => MAIN_ROOM.test(r.name) && (r.type === "BATHROOM") === !/^bed/i.test(kind));
      return m.length === 1 ? m[0]!.name : said;
    });
  /** Rooms named in the text: by their own name first ("bedroom 2"), then by kind ("the bedroom"). */
  const roomsIn = (text: string): DesignRoom[] => {
    const t = ownNames(text), s = t.toLowerCase();
    const full = ed.data.rooms.filter((r) => s.includes(r.name.toLowerCase()));
    if (full.length) return full.filter((r) => !full.some((o) => o !== r && o.name.length > r.name.length && o.name.toLowerCase().includes(r.name.toLowerCase())));
    if (MAIN_ROOM.test(t)) {
      const wantsBath = /\bbath|washroom/i.test(t);
      const m = ed.data.rooms.filter((r) => MAIN_ROOM.test(r.name) && (r.type === "BATHROOM") === wantsBath);
      if (m.length) return m;
    }
    for (const [type, re] of ROOM_WORDS) if (re.test(t)) return ed.data.rooms.filter((r) => r.type === type);
    return [];
  };
  const typeIn = itemTypesIn;

  type Pick = { item: DesignItem } | { ask: string } | null;
  /** described: a colour that says which one ("the blue rug"). */
  const itemIn = (t: string, described: string | null = null): Pick => {
    const named = ed.data.items.filter((i) => t.toLowerCase().includes(i.name.toLowerCase()));
    let types = typeIn(t);
    // People say "the TV" for the unit it stands on, when the design has no TV of its own.
    if (types[0] === "TV" && !ed.data.items.some((i) => i.type === "TV") && ed.data.items.some((i) => i.type === "TV_UNIT")) types = ["TV_UNIT"];
    let found = named.length ? named : ed.data.items.filter((i) => types.includes(i.type));
    if (!types.length && !named.length) {
      const sel = ed.data.items.find((i) => i.id === opts.selectedId);
      return sel && /\b(it|this|that|selected)\b/i.test(t) ? { item: sel } : null;
    }
    if (!found.length) return { ask: `There is no ${lower(ITEM_TYPES[types[0]!].name)} in this design yet. You can ask me to add one.` };
    if (found.length > 1 && described) {
      const same = found.filter((i) => i.finish?.toLowerCase().includes(described.toLowerCase()));
      if (same.length) found = same;
    }
    if (found.length > 1) {
      const sel = found.find((i) => i.id === opts.selectedId);
      if (sel) return { item: sel };
      const rooms = roomsIn(t);
      if (rooms.length) found = found.filter((i) => rooms.some((r) => r.id === i.roomId));
      if (!found.length) return { ask: `There is no ${lower(ITEM_TYPES[types[0] ?? "OTHER"].name)} in ${rooms.map((r) => r.name).join(" or ")}.` };
    }
    if (found.length > 1 && new Set(found.map((i) => i.roomId)).size === 1) return { ask: `There are ${found.length} of these in ${roomName(found[0]!.roomId)}. Click the ${lower(found[0]!.name)} you mean on the plan, then ask again.` };
    if (found.length > 1) return { ask: `Which ${lower(found[0]!.name)} do you mean: ${found.map((i) => roomName(i.roomId)).join(" or ")}? You can also click it on the plan.` };
    return { item: found[0]! };
  };

  /** The wall named for furniture: a side of the plan or a compass direction. Null when it cannot be placed (a note says why). */
  const wallNamed = (t: string): Wall | null | undefined => (/\bwalls?\b/i.test(t) ? WALL_WORDS.find(([, re]) => re.test(t))?.[0] ?? compass(t) : undefined);
  const AWAY = /\b(away from|off) the\b/i;
  /** The text without its rooms: "a rug in the green bedroom" is not a green rug. */
  const roomless = (t: string): string => {
    let s = withoutRooms(t);
    for (const [, re] of ROOM_WORDS) s = s.replace(re, " § ");
    return s.split(" ").filter(Boolean).join(" ").replace(/ ?\b(?:in|to|into|for|of|at) (?:the |my |our |both |all |every )?(?:[a-z-]+ ){0,2}§/g, " ");
  };
  /** The colour or material said of the item a part names: just before it ("a cream rug"), and after it ("in cream", "to white"). */
  const looksSaid = (t: string): { before: string | null; after: string | null; other: string | null; name: string } => {
    const s = roomless(t), [m, next] = mentions(s);
    if (!m) return { before: null, after: finishIn(s)?.text ?? null, other: null, name: "" };
    // The words between the article and the item describe it.
    const front = s.slice(0, m.start), near = front.slice(ARTICLES.reduce((at, w) => Math.max(at, ` ${front}`.lastIndexOf(` ${w} `) < 0 ? 0 : ` ${front}`.lastIndexOf(` ${w} `) + w.length + 1), 0)), b = finishIn(near);
    let other = near;
    for (const x of [...(b?.spans ?? [])].reverse()) other = other.slice(0, x.at) + other.slice(x.end);
    const strange = other.split(/[\s,]+/).filter((w) => w && !ORDINARY.test(w)).join(" ");
    const back = s.slice(m.end, next?.start ?? s.length).replace(/(?:,| and) (?:an?|the|my|our|one|two|\d) .*$/i, "").replace(PLACED, ""), a = finishIn(back);
    const link = a && back.slice(0, a.at).split(/[\s,]+/).filter(Boolean).every((w) => LINKS.test(w));
    return { before: b?.text ?? null, after: link ? a.text : null, other: strange || null, name: s.slice(m.start, m.end) };
  };
  const finishItem = (i: DesignItem, finish: string) => {
    const it = ed.data.items.find((x) => x.id === i.id);
    if (it && ed.setFinish(it, finish)) sayWhatShows(it.type, finish);
  };
  const sayWhatShows = (type: ItemType, finish: string) => {
    const why = notDrawn(type, lower(ITEM_TYPES[type].name), finish);
    if (why && !ed.notes.includes(why)) ed.notes.push(why);
  };
  /** "Make the sofa dark green", "both beds in blue", "the wardrobes should be white". True when it was about the look of furniture, done or not. */
  const readFinish = (t: string): boolean => {
    if (/^\s*(is|are|does|do we|what|which|why|how)\b/i.test(t)) return false;
    const { before, after } = looksSaid(t), finish = after ?? before;
    if (!finish) return false;
    if (/\bkitchen (cabinet|cupboard|unit|shutter)s?\b|\b(cabinet|cupboard|unit|shutter)s? (in|of) the kitchen\b/i.test(t)) {
      const runs = ed.data.items.filter((i) => i.type === "KITCHEN_COUNTER");
      if (!runs.length) ed.notes.push("There is no kitchen counter in this design yet.");
      for (const i of runs) finishItem(i, finish);
      return true;
    }
    const types = typeIn(withoutRooms(t));
    if (types[0] === "KITCHEN_COUNTER") return ed.notes.push("I can give the kitchen cabinets a colour, but not the worktop on its own yet. Say, for example, “make the kitchen cabinets white”.") > 0;
    const m = mentions(withoutRooms(t))[0], many = EACH.test(t) || Boolean(m && /[^s]s$/i.test(withoutRooms(t).slice(m.start, m.end)));
    if (types.length && many) {
      const rooms = roomsIn(t), all = ed.data.items.filter((i) => types.includes(i.type) && (!rooms.length || rooms.some((r) => r.id === i.roomId)));
      if (all.length) { for (const i of all) finishItem(i, finish); return true; }
    }
    return withItem(t, (i) => finishItem(i, finish), after ? before : null);
  };
  const addItem = (types: ItemType[], t: string, prefer?: DesignRoom): boolean => {
    const type = types.length > 1 && types === BEDS ? "BED_QUEEN" : types[0]!;
    const named = roomsIn(t);
    const rooms = named.length ? named : prefer ? [prefer] : homeRooms(ed.data, type);
    const looks = looksSaid(t), finish = [looks.before, looks.after].filter(Boolean).join(" ") || null;
    // "A small sofa": smaller than usual, not a change to the sofa that is there.
    const usual = ITEM_TYPES[type].width, width = mmIn(t) ?? (SMALLER.test(t) ? Math.round((usual * 0.85) / 50) * 50 : BIGGER.test(t) ? Math.round((usual * 1.15) / 50) * 50 : undefined);
    const had = ed.data.items.length;
    const said = (ok: boolean): boolean => {
      if (ed.data.items.length > had) {
        if (finish) sayWhatShows(type, finish);
        if (looks.other) ed.notes.push(`This is a plain ${lower(ITEM_TYPES[type].name)}: I could not do “${looks.other}”.`);
      }
      return ok;
    };
    const item = { type, width, finish, ...(type === "TV" ? tvSize(t) : null) }, wall = AWAY.test(t) ? undefined : wallNamed(t);
    if (wall === null) return false;
    if (named.length > 1 && EACH.test(t)) return said(ed.addToEach(item, named));
    // "two plants", "2 plants"; a plural without a number means a pair ("bedside tables").
    const m = mentions(t)[0];
    const before = m ? (/\b(\d|one|two|three|four|five|six|pair of|couple of)\s+(?:\w+\s+)?$/i.exec(t.slice(0, m.start))?.[1]?.toLowerCase() ?? null) : null;
    const plural = m ? /[^s]s$/i.test(t.slice(m.start, m.end)) : false;
    return said(ed.add(item, rooms, before === null ? (plural ? 2 : 1) : Number(before) || COUNTS.indexOf(before) + 1 || 2, wall));
  };

  /**
   * "4 chairs around the dining table", "a bedside table next to the bed": the second piece says where, it is not a second
   * thing to add. findSpot() puts them together, so only the first piece is left, and the room of the second.
   */
  const together = (t: string): { text: string; room?: DesignRoom } => {
    const [a, b, more] = mentions(t);
    if (!a || !b || more) return { text: t };
    const type = typeIn(t.slice(a.start, a.end))[0], partners = typeIn(t.slice(b.start, b.end)), link = BESIDE.test(t.slice(a.end, b.start));
    const near = type && link ? ed.data.items.filter((i) => partners.includes(i.type) && GOES_WITH[type]?.includes(i.type)) : [];
    if (!near.length) return { text: t };
    const rooms = roomsIn(t), here = rooms.length ? near.filter((i) => rooms.some((r) => r.id === i.roomId)) : near;
    return { text: `${t.slice(0, a.end)}${t.slice(b.end)}`, room: ed.room((here[0] ?? near[0]!).roomId) };
  };

  const move = (item: DesignItem, t: string) => {
    const target = roomsIn(t).filter((r) => r.id !== item.roomId);
    const wall = wallNamed(t);
    if (wall === null) return;
    if (wall && AWAY.test(t)) return void ed.moveOff(item, wall);
    // "to bedroom 2" is a place to go; "in bedroom 2" only says which item.
    if (target.length && /\b(to|into)\b/i.test(t)) return void ed.moveToRoom(item, target, wall);
    if (wall) return void ed.moveElsewhere(item, wall);
    const dir = /\bleft\b/i.test(t) ? "left" : /\bright\b/i.test(t) ? "right" : /\b(up|back)\b/i.test(t) ? "up" : /\b(down|forward)\b/i.test(t) ? "down" : null;
    if (dir) ed.nudge(item, dir, mmIn(t) ?? 300);
    else ed.moveElsewhere(item);
  };

  const withItem = (t: string, f: (i: DesignItem) => void, described: string | null = null): boolean => {
    const p = itemIn(t, described);
    if (!p) return false;
    if ("ask" in p) ed.notes.push(p.ask);
    else f(p.item);
    return true;
  };
  const setStyle = (t: string): boolean => {
    const p = STYLE_PRESETS.find((s) => s.words.test(t));
    // "A white sofa" or "white walls" is about one thing, not the whole home's style.
    if (!p || typeIn(t).length || SURFACE.test(t)) return false;
    ed.setStyle({ name: p.name, notes: p.notes });
    return true;
  };

  /** Rooms named in the text, in order, one group per name; "bedroom" with two bedrooms is one group of two. */
  const namedRooms = (t: string): DesignRoom[][] => {
    let s = ownNames(t).toLowerCase();
    const found: { at: number; rooms: DesignRoom[] }[] = [];
    const take = (at: number, length: number, rooms: DesignRoom[]) => {
      if (at < 0 || !rooms.length) return;
      found.push({ at, rooms });
      s = s.slice(0, at) + "#".repeat(length) + s.slice(at + length);
    };
    for (const r of [...ed.data.rooms].sort((a, b) => b.name.length - a.name.length)) take(s.indexOf(r.name.toLowerCase()), r.name.length, [r]);
    const main = /\b(master|primary|main) (bath ?room|bed ?room|bath|washroom)\b/.exec(s);
    if (main) take(main.index, main[0].length, roomsIn(main[0]));
    for (const [type, re] of ROOM_WORDS) { const m = re.exec(s); if (m) take(m.index, m[0].length, ed.data.rooms.filter((r) => r.type === type)); }
    return found.sort((a, b) => a.at - b.at).map((f) => f.rooms);
  };
  const withoutRooms = (t: string) => ed.data.rooms.reduce((s, r) => s.replace(r.name.toLowerCase(), " "), ownNames(t).toLowerCase());
  const which = (g: DesignRoom[]) => (g.length === 1 ? g[0]! : (ed.notes.push(`Which room do you mean: ${g.map((r) => r.name).join(" or ")}?`), null));
  /** The side of the plan a compass word means here. Undefined: no such word. Null: one that cannot be placed; a note says why. */
  const compass = (t: string): Wall | null | undefined => {
    if (!COMPASS.test(t)) return undefined;
    const direction = compassIn(t), { north } = ed.data;
    if (direction && north) return compassSide(direction, north);
    ed.notes.push(direction ? "The plan does not know where north is yet. Tell me, for example “North is at the top”, or say left, right, top or bottom, as drawn." : "Say one direction: north, east, south or west.");
    return null;
  };
  const sideIn = (t: string): Wall | null => WALL_WORDS.find(([, re]) => re.test(t))?.[0] ?? (/\bup\b/i.test(t) ? "N" : /\bdown\b/i.test(t) ? "S" : null);
  let rulesOnly = false, lastRoom: DesignRoom | null = null;

  /** "North is at the top", "the left side faces east", "the main door faces west". True when it was about the compass. */
  const readNorth = (t: string): boolean => {
    const direction = compassIn(t);
    if (!direction || !/\b(is|faces?|facing|points?)\b/i.test(t) || COMPASS_OF.test(t) || ADD.test(t) || typeIn(withoutRooms(t)).length) return false;
    let side: Wall | null;
    if (OPENING.test(t)) {
      if (!/\b(main|front|entrance) door (is )?fac(es|ing)\b/i.test(t)) return false;
      const doors = ed.data.openings.filter((o) => o.kind === "DOOR" && !openingsAtOthers(ed.data, o));
      if (doors.length !== 1) return ed.notes.push(`${doors.length ? "The plan has more than one door to the outside" : "The plan has no main door yet"}, so tell me the side instead, for example “North is at the top”.`) > 0;
      side = doors[0]!.wall;
    } else {
      side = sideIn(t);
      // "The bedroom on the left faces north" says little about the plan; "its left wall faces north" does.
      if (!side || (namedRooms(t).length && !/\bwall\b/i.test(t))) return false;
    }
    ed.setNorth(WALLS[(WALLS.indexOf(side) - WALLS.indexOf(direction) + 4) % 4]!);
    return true;
  };

  /** "The kitchen is to the right of the living room", "turn the kitchen". True when it was about a room, done or not. */
  const readRoom = (t: string): boolean => {
    if (typeIn(withoutRooms(t)).length || OPENING.test(t)) return false;
    const far = COMPASS_OF.exec(t);
    const side = far ? { wall: null, at: far.index, end: far.index + far[0].length } : SIDES.flatMap(([wall, re]) => { const m = re.exec(t); return m ? [{ wall, at: m.index, end: m.index + m[0].length }] : []; })[0];
    if (side) {
      const a = namedRooms(t.slice(0, side.at)), after = t.slice(side.end), b = namedRooms(after);
      if (a.length !== 1) return false;
      const it = !b.length && /\b(it|that)\b/i.test(after) ? lastRoom : null;
      if (b.length !== 1 && !it) return false;
      const room = which(a[0]!), other = room && (it ?? which(b[0]!));
      const wall = far ? compass(far[0]) : side.wall;
      if (room && other && !(far && !wall)) { ed.placeRoom(ed.room(room.id)!, ed.room(other.id)!, wall ?? null); lastRoom = room; }
      return true;
    }
    const named = namedRooms(t);
    if (named.length !== 1 || /\binto\b/i.test(t) || !(TURN.test(t) || MOVE.test(t))) return false;
    const room = which(named[0]!), dir = sideIn(t);
    if (!TURN.test(t) && !dir) return false;
    if (!room) return true;
    const by = mmIn(t) ?? 500;
    if (TURN.test(t)) ed.turnRoom(room);
    else ed.moveRoomTo(room, room.x + (dir === "E" ? by : dir === "W" ? -by : 0), room.y + (dir === "S" ? by : dir === "N" ? -by : 0));
    return true;
  };

  /** "Add a door between the kitchen and the living room", "a window on the left wall of bedroom 2". */
  const readOpening = (t: string): boolean => {
    const m = OPENING.exec(t);
    if (!m || typeIn(withoutRooms(t)).length) return false;
    const remove = REMOVE.test(t);
    if (!remove && !ADD.test(t) && !/\b(is|are|has|have|there)\b/i.test(t) && !/^an? /i.test(t)) return false;
    const drawn = WALL_WORDS.find(([, re]) => re.test(t))?.[0], facing = drawn ?? compass(t);
    if (facing === null) return true;
    const word = m[2]!.toLowerCase(), kind: OpeningKind = word === "window" ? "WINDOW" : word === "door" ? "DOOR" : "OPENING";
    const name = m[1] ? MAIN_DOOR : kind.toLowerCase(), groups = namedRooms(t.replace(m[0], " "));
    const wall = facing ?? null;
    const rooms = groups.map(which);
    if (rooms.some((r) => !r)) return true;
    const [a, b] = rooms as DesignRoom[];
    if (remove) return void ed.removeOpening(kind, rooms as DesignRoom[], wall, name), true;
    if (!a) return ed.notes.push(`Which room is the ${name} in, and on which wall?`) > 0;
    const width = mmIn(t) ?? (m[1] ? 1000 : undefined);
    const count = Math.min(3, Math.max(1, COUNTS.indexOf(/\b(one|two|three)\b/i.exec(t)?.[1]?.toLowerCase() ?? "one") + 1));
    if (b && kind === "WINDOW") return ed.notes.push("Tell me about one window at a time: the room and the wall it is on.") > 0;
    for (let i = 0; i < count && ed.addOpening({ kind, name, width }, ed.room(a.id)!, { other: b && ed.room(b.id), wall }); i++);
    lastRoom = a;
    return true;
  };

  /** Kitchen shapes, sinks and hobs, wardrobe doors, lofts, drawers. True when it was about an inside, done or not. */
  const readInside = (t: string): boolean => {
    const types = typeIn(withoutRooms(t)), about = (x: ItemType) => types.includes(x), other = types.some((x) => !["KITCHEN_COUNTER", "WARDROBE", "STORAGE", "BASIN"].includes(x));
    if (other || /\bchest of\b/i.test(t)) return false;
    const chosen = opts.selectedId ? ed.data.items.find((i) => i.id === opts.selectedId) ?? null : null;
    const kitchens = (() => { const named = roomsIn(t); return (named.length ? named : ed.data.rooms).filter((r) => r.type === "KITCHEN"); })();
    const inKitchen = /\bkitchen\b/i.test(t) || about("KITCHEN_COUNTER") || (chosen?.type === "KITCHEN_COUNTER" && !about("WARDROBE"));
    const kitchen = () => (kitchens.length === 1 ? kitchens[0]! : (ed.notes.push(kitchens.length ? `Which kitchen: ${kitchens.map((r) => r.name).join(" or ")}?` : "There is no kitchen in this design."), null));
    const finish = FINISH.test(t) ? finishIn(roomless(t))?.text ?? null : null;

    const shape = SHAPES.find(([, re]) => re.test(t))?.[0];
    if (shape && (inKitchen || shape === "ISLAND") && !about("WARDROBE")) {
      const r = kitchen();
      if (r) ed.layKitchen(r, shape, finish);
      return true;
    }
    const service = /\b(hob|stove|cook ?top|gas)\b/i.test(t) ? "HOB" as const : /\bsink\b/i.test(t) ? "SINK" as const : null;
    const swap = /\b(swap|switch|exchange)\b/i.test(t) && /\bsink\b/i.test(t) && /\b(hob|stove|cook ?top|gas)\b/i.test(t);
    const to = /\bwindow\b/i.test(t) ? "window" as const : /\bleft\b/i.test(t) ? "left" as const : /\bright\b/i.test(t) ? "right" as const : null;
    if (service && (swap || (to && (MOVE.test(t) || ADD.test(t)))) && !roomsIn(t).some((r) => r.type === "BATHROOM")) {
      const r = kitchen();
      if (r && swap) ed.swapServices(r);
      else if (r) ed.moveService(r, service, to!);
      return true;
    }
    const overhead = OVERHEAD.test(t);
    if (overhead && (ADD.test(t) || REMOVE.test(t)) && (inKitchen || kitchens.length === 1)) {
      const r = kitchen(), runs = r ? ed.data.items.filter((i) => i.roomId === r.id && i.type === "KITCHEN_COUNTER" && atWall(ed.data, i)) : [];
      if (r && !runs.length) ed.notes.push(`There is no kitchen counter in ${r.name} yet.`);
      for (const i of runs) ed.setAbove(i, !REMOVE.test(t));
      return true;
    }

    // A wardrobe: named, chosen, or the only one meant by "sliding doors" or "a loft".
    const front = /\bsliding\b/i.test(t) ? "SLIDING" as const : /\b(hinged|swing|openable)\b/i.test(t) ? "HINGED" as const : null, loft = /\blofts?\b/i.test(t), inside = INSIDE.find(([, re]) => re.test(t))?.[0];
    if (about("WARDROBE") && NEW_WARDROBE.test(t) && (front || loft || finish)) {
      const had = new Set(ed.data.items.map((i) => i.id));
      addItem(["WARDROBE"], t);
      for (const i of ed.data.items.filter((x) => !had.has(x.id))) {
        if (front && ed.data.items.some((x) => x.id === i.id) && fitOf(ed.data, i)?.front !== front) ed.setFront(i, front);
        if (loft) ed.setAbove(ed.data.items.find((x) => x.id === i.id)!, true);
        if (finish) ed.setFinish(ed.data.items.find((x) => x.id === i.id)!, finish);
      }
      return true;
    }
    const wardrobeWords = about("WARDROBE") || chosen?.type === "WARDROBE" || loft;
    const each = (f: (i: DesignItem) => void): boolean => {
      const rooms = roomsIn(t);
      if (EACH.test(t) || /\bwardrobes\b/i.test(t)) {
        const all = ed.data.items.filter((i) => i.type === "WARDROBE" && (!rooms.length || rooms.some((r) => r.id === i.roomId)));
        for (const i of all) f(i);
        return all.length > 0;
      }
      if (!about("WARDROBE") && chosen?.type === "WARDROBE") return f(chosen), true;
      return withItem(about("WARDROBE") ? t : `${t} wardrobe`, f);
    };
    if (loft && (ADD.test(t) || REMOVE.test(t))) return each((i) => void ed.setAbove(i, !REMOVE.test(t)));
    if (front && wardrobeWords && (about("WARDROBE") || !ADD.test(t)) && !/\bwindows?\b/i.test(t)) return each((i) => void ed.setFront(i, front));
    if (inside && (ADD.test(t) || REMOVE.test(t) || /\bmore\b/i.test(t)) && (wardrobeWords || inKitchen)) {
      const take = REMOVE.test(t);
      if (wardrobeWords && !(inKitchen && !about("WARDROBE"))) return each((i) => void (take ? ed.takeOut(i, inside) : ed.putInside(i, inside)));
      if (inside !== "INNER_DRAWERS") return false;
      const r = kitchen(), kind: ModuleType = take ? "DRAWERS" : "CUPBOARD";
      const run = r && (ed.data.items.find((i) => i.roomId === r.id && fitOf(ed.data, i)?.modules.some((m) => m.type === kind)) ?? null);
      if (r && !run) ed.notes.push(take ? `There are no drawers in ${r.name}.` : `There is no cupboard left in ${r.name} to turn into drawers.`);
      if (run) void (take ? ed.takeOut(run, "DRAWERS") : ed.putInside(run, "DRAWERS"));
      return true;
    }
    if (finish && (wardrobeWords || inKitchen)) {
      if (wardrobeWords) return each((i) => void ed.setFinish(i, finish));
      const r = kitchen();
      for (const i of r ? ed.data.items.filter((x) => x.roomId === r.id && x.type === "KITCHEN_COUNTER") : []) ed.setFinish(i, finish);
      return true;
    }
    return false;
  };

  /** The rooms a finish or a light is for. None named: the whole home for finishes; a question for lights that need a place. */
  const targets = (t: string): DesignRoom[] => {
    if (WHOLE_HOME.test(t)) return ed.data.rooms;
    // "The bathroom next to the kitchen" is about the bathroom.
    const m = /\b(next to|beside|near|opposite|adjoining|attached to|between)\b/i.exec(t), first = m ? roomsIn(t.slice(0, m.index)) : [];
    return (first.length ? first : roomsIn(t)).map((r) => ed.room(r.id)!);
  };

  /** "White marble floor in the kitchen", "sage green walls in both bedrooms". True when it was about a surface, done or not. */
  const readSurface = (t: string, inherited: DesignRoom[] = []): boolean => {
    const named = withoutRooms(t), floor = FLOOR_WORD.test(t), walls = WALLS_WORD.test(t) || /\bpaint\b/i.test(t), kind = SURFACE_KINDS.find(([, re]) => re.test(named))?.[0], tiled = kind?.startsWith("tile-") || kind === "marble" || kind === "terrazzo";
    if (/\b(splash ?back|back ?splash)\b/i.test(t)) return ed.notes.push("I can finish all the walls of a room, but not a backsplash on its own yet.") > 0;
    if ((!floor && !walls && !tiled) || typeIn(named).length || OPENING.test(t) || /\bceilings?\b/i.test(t)) return false;
    // "White walls and an oak floor in the bedroom": one part each, in the rooms named once.
    const pieces = t.split(/,| and | & /i).filter((x) => x.trim()), rooms = targets(t);
    if (floor && walls && pieces.length > 1 && pieces.every((p) => FLOOR_WORD.test(p) !== WALLS_WORD.test(p) || roomsIn(p).length)) {
      return pieces.filter((p) => FLOOR_WORD.test(p) || WALLS_WORD.test(p)).map((p) => readSurface(p, rooms)).some(Boolean);
    }
    const colours = coloursIn(named.replace(/(?:[\w-]+ )?grout\b/i, " ")), grout = /\bgrout\b/i.test(named) ? coloursIn(/((?:[\w-]+ ){1,2})grout\b/i.exec(named)?.[1] ?? "")[0] : undefined;
    const undo = REMOVE.test(t) || /\b(plain|back to normal|as before|original)\b/i.test(t) && !colours.length && !kind;
    if (!undo && !colours.length && (!kind || kind === "paint")) return false;
    if (walls && !floor && /\bwall\b/i.test(t) && (/\b(one|an?|accent|feature|this|that|behind)\b/i.test(t) || WALL_WORDS.some(([, re]) => re.test(t)) || COMPASS.test(t))) return ed.notes.push("I can finish all the walls of a room together, not one wall on its own yet.") > 0;
    const parts: SurfacePart[] = floor && walls ? ["floor", "walls"] : floor ? ["floor"] : walls ? ["walls"] : ["floor"];
    for (const part of parts) {
      const some = rooms.length ? rooms : inherited;
      // A colour alone: paint on walls; on a floor, the same kind as now in that colour.
      const id: FinishId = kind && !(part === "floor" && kind === "paint") ? kind : part === "walls" ? "paint" : "wood-plank";
      const of = some.length ? some : ed.data.rooms.filter((r) => part === "walls" || FINISHES[id].material !== "WOOD" || !WET_ROOMS.includes(r.type));
      if (undo) { ed.setSurface(of, part, null); continue; }
      const now = part === "floor" && !kind ? of[0]?.surfaces?.floor : undefined, size = tileMm(t);
      const shine = /\b(polished|glossy?|shiny|mirror)\b/i.test(t) ? 0.9 : /\b(matte?|unpolished|rough|anti[- ]?skid)\b/i.test(t) ? 0.1 : /\bsatin\b/i.test(t) ? 0.4 : undefined;
      const finishId = (now?.finishId ?? (part === "floor" && !kind && of.every((r) => WET_ROOMS.includes(r.type)) ? "tile-square" : id)) as FinishId, usual = finishKind(finishId)!.colours;
      const picked = colours.length || grout ? [colours[0] ?? now?.colours?.[0] ?? usual[0], ...(colours[1] || grout ? [colours[1] ?? (usual[0] !== usual[1] ? usual[1] : colours[0] ?? usual[1])] : []), ...(grout ? [grout] : [])] : undefined;
      const finish: SurfaceFinish = { ...now, finishId, ...(picked ? { colours: picked } : {}), ...(size && finishId !== "paint" ? { sizeMm: size } : {}), ...(shine !== undefined ? { shine } : {}) };
      ed.setSurface(of, part, finish);
    }
    return true;
  };

  /** "Warm lights in the bedroom", "two pendants over the dining table", "dimmer". True when it was about lights, done or not. */
  const readLight = (t: string, inherited: DesignRoom[] = []): boolean => {
    if (!LIGHT_WORD.test(t) || /\blight (oak|wood|colou?rs?|gr[ae]y|blue|green|brown|pink|finish|tones?)\b/i.test(t) && !/\b(lights|lighting|lamps?)\b/i.test(t)) return false;
    const fixture = FIXTURE_WORDS.find(([, re]) => re.test(t))?.[0] ?? null, kelvin = kelvinIn(t), here = targets(t), named = here.length ? here : inherited;
    if (/\b(table|desk|bedside|night) ?lamps?\b/i.test(t)) return ed.notes.push("I can add ceiling, wall and hanging lights and floor lamps, but not table lamps yet.") > 0;
    const others = ed.data.rooms.filter((r) => r.type !== "BALCONY"), rooms = named.length ? named : others;
    if (REMOVE.test(t) || /\bno lights?\b/i.test(t)) return void ed.removeLights(named.length ? named : ed.data.rooms, fixture), true;
    const by = /\b(brighter|more light|increase)\b/i.test(t) ? 0.2 : /\b(dimmer|softer|less|reduce|lower)\b/i.test(t) ? -0.2 : undefined, brightness = by !== undefined ? undefined : /\b(dim|soft|low)\b/i.test(t) ? 0.35 : /\bbright\b/i.test(t) ? 1 : undefined;
    const said = mentions(withoutRooms(t).replace(/\b(floor|table|reading|standing) lamps?\b/gi, " ")).length > 0;
    if (fixture && !(by !== undefined || (/\b(make|change|turn|set)\b/i.test(t) && (kelvin || brightness) && !ADD.test(t)))) {
      let at: DesignItem | undefined, where = named;
      if (said) {
        const p = itemIn(t);
        if (p && "ask" in p) return ed.notes.push(p.ask) > 0;
        if (p) { at = p.item; where = [ed.room(p.item.roomId)!]; }
      }
      // A pendant or a lamp needs a place; downlights, strips and wall lights suit any room.
      if (!where.length && (fixture === "PENDANT" || fixture === "FLOOR_LAMP")) {
        const home = ed.data.items.find((i) => i.type === (fixture === "PENDANT" ? "DINING_TABLE" : "SOFA"));
        if (!home) return ed.notes.push(`Which room is the ${fixture === "PENDANT" ? "pendant light" : "floor lamp"} for?`) > 0;
        where = [ed.room(home.roomId)!];
        if (fixture === "PENDANT") at = home;
      } else if (fixture === "PENDANT" && !at && where.length === 1) at = ed.data.items.find((i) => i.roomId === where[0]!.id && i.type === "DINING_TABLE");
      const n = /\b(\d{1,2}|one|two|three|four|five|six|a pair of)\s+(?!k\b)(?:[\w-]+ ){0,3}?(?:down|spot|pendant|wall|lamp|light|recessed|ceiling|floor|chandelier|sconce|hanging|cob)/i.exec(t)?.[1]?.toLowerCase();
      const count = n ? Number(n) || (n === "a pair of" ? 2 : COUNTS.indexOf(n) + 1) : undefined;
      ed.addLightsTo(where.length ? where : others, { fixture, count, kelvin, brightness, at });
      return true;
    }
    if (kelvin === undefined && brightness === undefined && by === undefined) {
      if (!ADD.test(t)) return false;
      ed.addLightsTo(rooms, { fixture: "DOWNLIGHT" });
      return true;
    }
    ed.tuneLights(rooms, { kelvin, brightness, by }, fixture);
    return true;
  };

  /** "Warm lights and white walls in the bedroom": each to its own reader, in the rooms named once. */
  const readLooks = (t: string): boolean => {
    const pieces = t.split(/,| and | & /i).filter((x) => x.trim()), lit = pieces.filter((p) => LIGHT_WORD.test(p)), rest = pieces.filter((p) => !LIGHT_WORD.test(p));
    if (lit.length && rest.some((p) => FLOOR_WORD.test(p) || WALLS_WORD.test(p)) && rest.every((p) => FLOOR_WORD.test(p) || WALLS_WORD.test(p))) {
      const rooms = targets(t);
      return [...rest.map((p) => readSurface(p, rooms)), ...lit.map((p) => readLight(p, rooms))].some(Boolean);
    }
    return readLight(t);
  };

  const hadLights = Boolean(data.lights?.length);
  const said = parts(tidy(text));
  for (const words of said) {
    const beside = ADD.test(words) ? together(words) : { text: words }, t = beside.text;
    if ((!NEGATIVE.test(t) || /\bno lights?\b/i.test(t)) && readLooks(t)) continue;
    if (!NEGATIVE.test(t) && readSurface(t)) continue;
    if (!NEGATIVE.test(t) && (readNorth(t) || readInside(t) || readOpening(t) || readRoom(t))) {
      rulesOnly = true;
      continue;
    }
    const swap = SWAP.exec(t);
    let ok = false;
    if (NEGATIVE.test(t)) ok = false;
    else if (swap && typeIn(swap[1]!).length && typeIn(swap[2]!).length) {
      ok = withItem(t.slice(0, t.indexOf(swap[2]!)), (old) => {
        const room = ed.room(old.roomId)!;
        // Nothing half-done: the old item comes back when the new one does not fit.
        ed.together(() => ed.remove(old) && addItem(typeIn(swap[2]!), swap[2]!, room));
      });
    } else if (REMOVE.test(t)) ok = withItem(t, (i) => void ed.remove(i), looksSaid(t).before);
    else if (TURN.test(t)) ok = withItem(t, (i) => void ed.turn(i), looksSaid(t).before);
    else if (MOVE.test(t)) ok = withItem(t, (i) => move(i, t), looksSaid(t).before);
    else if (KEEP.test(t) && typeIn(t).length)
      ok = withItem(t, (i) => {
        ed.keep(i);
        // "We have a brown leather sofa": the design shows theirs.
        const { before, after } = looksSaid(t), own = [before, after].filter(Boolean).join(" ");
        if (own) finishItem(i, own);
      });
    // "I want the sofa in green" is about the sofa that is there.
    else if (/\b(need|want)\b/i.test(t) && /\b(the|my|our)\b/i.test(t) && readFinish(t)) ok = true;
    else if (ADD.test(t) && typeIn(t).length && ((!BIGGER.test(t) && !SMALLER.test(t)) || NEW_ONE.test(t))) {
      addItem(typeIn(t), t, beside.room);
      ok = true;
    } else if ((BIGGER.test(t) || SMALLER.test(t) || SIZE.test(t)) && (typeIn(t).length || /\b(it|this|that)\b/i.test(t)))
      ok = withItem(t, (i) => {
        const tv = i.type === "TV" ? tvSize(t) : null;
        if (tv) return void ed.resize(i, tv);
        const mm = mmIn(t), sign = SMALLER.test(t) ? -1 : 1;
        const by = mm !== null && /\bby\b/i.test(t);
        const width = mm !== null && !by ? mm : i.width + sign * (by ? mm! : Math.max(100, Math.round((i.width * 0.1) / 50) * 50));
        ed.resize(i, { width, ...(i.type === "TV" ? { height: Math.round((i.height * width) / i.width) } : {}) });
        // "Bigger and dark green".
        const { after } = looksSaid(t.replace(BIGGER, " ").replace(SMALLER, " ").replace(SIZE, " "));
        if (after) finishItem(i, after);
      }, looksSaid(t).before);
    else if (readFinish(t)) ok = true;
    if (!ok && !NEGATIVE.test(t)) ok = setStyle(t);
    if (!ok && /\b(quotes?|quotations?)\b/i.test(t)) {
      ed.notes.push("Open “Quotes from makers” under the plan: choose the parts, and up to five approved makers can send you a price.");
      rulesOnly = said.length === 1;
      continue;
    }
    if (!ok && PRICE.test(t)) {
      ed.notes.push("Open “Parts and cost” under the plan to see what this design needs and what it may cost. I cannot design to a budget yet.");
      rulesOnly = said.length === 1;
      continue;
    }
    // "against the left wall" was followed above, when the wall was named.
    const onWall = /\b(against|along|by the|away from)\b/i.test(t) && /\bwall\b/i.test(t) && (WALL_WORDS.some(([, re]) => re.test(t)) || compassIn(t) !== null) && !(ADD.test(t) && AWAY.test(t));
    const where = ok && !onWall ? PLACED.exec(t)?.[0] : undefined;
    if (where && !notUnderstood.includes(where)) notUnderstood.push(where);
    const quoted = words.length > 120 ? `${words.slice(0, 117)}…` : words;
    if (!ok && !notUnderstood.includes(quoted)) notUnderstood.push(quoted);
  }
  // The same sentence about two counters is said once.
  if (!hadLights && ed.data.lights?.length) ed.done.push("Lights show the look only: an electrician plans the wiring.");
  return { ops: ed.ops, done: [...new Set(ed.done)], notes: ed.notes, notUnderstood, rulesOnly };
}

/* ---------- The first message ---------- */

export type DesignBrief = { title: string; templateId: string; templateNote: string | null; result: DesignRequestResult };

/** Reads a first brief ("A calm 2BHK in light oak…"): picks the starting plan (or uses the measured rooms, when there are any) and applies what the rules understand. */
export function readDesignBrief(message: string, dataFor: (templateId: string) => DesignData, measured: DesignData | null = null): DesignBrief {
  const text = tidy(message);
  const m = /\b(\d)[ -]?(bhk|bed ?rooms?)\b/i.exec(text) ?? /\b(one|two|three|four|five)[- ](bhk|bed ?rooms?)\b/i.exec(text);
  const beds = m ? (Number(m[1]) || ["one", "two", "three", "four", "five"].indexOf(m[1]!.toLowerCase()) + 1) : null;
  const single = beds === null && /\b(my|a|one|this|the|our) (small |big |large )?(room|bed ?room|living room|study)\b/i.test(text);
  const templateId = beds === 1 ? "1bhk" : beds ? "2bhk" : single ? "room" : "2bhk";
  const templateNote = measured ? null :
    beds && beds > 2 ? `I can start from 1BHK and 2BHK plans today, so this begins as a 2BHK, not a ${beds}BHK.` : beds === null && !single ? "You did not say how big the home is, so this starts from a 2BHK plan." : null;
  const firstLine = text.trim().split(/[.\n!?]/)[0]!.trim();
  const title = (firstLine || "New design").slice(0, 60).trim();
  // The words that chose the plan are used up; what is left is the request.
  const rest = m ? text.replace(m[0], "home") : text;
  return { title, templateId, templateNote, result: readDesignRequest(measured ?? dataFor(templateId), rest) };
}
