/**
 * Floors and walls of a room (SSOT 137.3, studio-3d-plan phase 2). A finish is a pattern with colours, the size of one
 * tile or plank, and how much it shines: data, so the plan, 3D, the parts list and the chat all say the same thing.
 *
 * - Nothing here judges taste: any finish may go in any room (SSOT 137.2). Paint is for walls only.
 * - Until the customer chooses, a room has the design's own style on its floor and plain walls (surfaceOf).
 * - Names are looks, not products: no brand, no price.
 */
import type { DesignData, DesignRoom, SurfaceFinish, SurfacePart } from "./design.ts";

export type FinishPattern = "PLAIN" | "PLANK" | "HERRINGBONE" | "GRID" | "METRO" | "HEXAGON" | "SCALE" | "MOSAIC" | "ENCAUSTIC" | "TERRAZZO" | "MARBLE" | "SLAB" | "LEDGE";
export type FinishMaterial = "WOOD" | "TILE" | "STONE" | "PAINT";
export type FinishKind = {
  /** "Oak plank" reads as colour + name. */
  name: string;
  material: FinishMaterial;
  pattern: FinishPattern;
  /** Main, second and grout or joint. */
  colours: [string, string, string];
  sizeMm: number;
  shine: number;
};

/** The kinds the Studio can draw. Ids are stored in designs: add, never rename. */
export const FINISHES = {
  "wood-plank": { name: "wood planks", material: "WOOD", pattern: "PLANK", colours: ["#C9A27A", "#C9A27A", "#3A2A1E"], sizeMm: 180, shine: 0.3 },
  "wood-herringbone": { name: "herringbone wood", material: "WOOD", pattern: "HERRINGBONE", colours: ["#B98C5E", "#B98C5E", "#3A2A1E"], sizeMm: 90, shine: 0.3 },
  "tile-square": { name: "square tiles", material: "TILE", pattern: "GRID", colours: ["#D8D6D1", "#D8D6D1", "#A7A6A2"], sizeMm: 600, shine: 0.55 },
  "tile-metro": { name: "metro tiles", material: "TILE", pattern: "METRO", colours: ["#F1F1EE", "#F1F1EE", "#C9C9C5"], sizeMm: 150, shine: 0.75 },
  "tile-hexagon": { name: "hexagon tiles", material: "TILE", pattern: "HEXAGON", colours: ["#E9E8E4", "#8A97A3", "#9A9A96"], sizeMm: 200, shine: 0.45 },
  "tile-scale": { name: "fish scale tiles", material: "TILE", pattern: "SCALE", colours: ["#4F9A9C", "#3F8588", "#E4ECEA"], sizeMm: 120, shine: 0.8 },
  "tile-mosaic": { name: "mosaic tiles", material: "TILE", pattern: "MOSAIC", colours: ["#5FA9C6", "#2F7FA6", "#DDE6E8"], sizeMm: 25, shine: 0.75 },
  "tile-pattern": { name: "patterned cement tiles", material: "TILE", pattern: "ENCAUSTIC", colours: ["#ECE5D8", "#2C5670", "#CFC8BA"], sizeMm: 200, shine: 0.25 },
  terrazzo: { name: "terrazzo", material: "STONE", pattern: "TERRAZZO", colours: ["#E6E3DC", "#8D8A84", "#C9A58C"], sizeMm: 600, shine: 0.6 },
  marble: { name: "marble", material: "STONE", pattern: "MARBLE", colours: ["#F0EEE9", "#A9A8A6", "#D3D0C9"], sizeMm: 800, shine: 0.85 },
  stone: { name: "stone slabs", material: "STONE", pattern: "SLAB", colours: ["#B9B4AB", "#A9A49B", "#7F7B74"], sizeMm: 600, shine: 0.3 },
  "stone-ledge": { name: "stacked stone", material: "STONE", pattern: "LEDGE", colours: ["#8B8984", "#6F6D69", "#46443F"], sizeMm: 100, shine: 0.1 },
  paint: { name: "paint", material: "PAINT", pattern: "PLAIN", colours: ["#EDEBE6", "#EDEBE6", "#EDEBE6"], sizeMm: 1000, shine: 0.08 },
} as const satisfies Record<string, FinishKind>;
export type FinishId = keyof typeof FINISHES;
export const FINISH_IDS = Object.keys(FINISHES) as FinishId[];
export const finishKind = (id: string): FinishKind | null => (Object.hasOwn(FINISHES, id) ? FINISHES[id as FinishId] : null);

export const SURFACE_LIMITS = { sizeMin: 10, sizeMax: 3000 } as const;

/* ---------- Colours by name. Customer finishes: the platform palette does not apply to them. ---------- */

type Named = { name: string; hex: string; words: RegExp };
const n = (name: string, hex: string, words = name): Named => ({ name, hex, words: new RegExp(`\\b(${words})\\b`, "i") });
/** Order matters: "off-white" before "white", "dark grey" before "grey". */
export const COLOURS: Named[] = [
  n("off-white", "#EDE8DD", "off[- ]?white|ivory|cream"), n("dark grey", "#54575B", "(?:dark|charcoal|slate) gr[ae]y|charcoal|slate"), n("light grey", "#CDCFD1", "(?:light|pale|soft) gr[ae]y"),
  n("sage green", "#A3B19B", "sage(?: green)?"), n("olive green", "#74784F", "olive(?: green)?"), n("mint green", "#B9D8C6", "mint(?: green)?"), n("dark green", "#2F5140", "(?:dark|deep|bottle|forest|emerald) green|emerald"),
  n("navy blue", "#26374F", "navy(?: blue)?|(?:dark|deep|midnight) blue"), n("sky blue", "#A9C9DD", "(?:sky|light|pale|powder|baby) blue"), n("teal", "#2F7C80", "teal|turquoise|peacock"),
  n("blush pink", "#E3C3BB", "blush(?: pink)?|(?:light|pale|baby|dusty) pink"), n("terracotta", "#B9694A"), n("mustard", "#C79A3B"), n("beige", "#DCCDB6", "beige|sand|tan|taupe|cream"), n("maroon", "#6B2F35", "maroon|burgundy|wine"),
  n("walnut", "#7A5239"), n("teak", "#A8713F"), n("oak", "#C9A27A", "(?:light |natural )?oak"), n("ash", "#D8CDBB"), n("wenge", "#46342A"), n("cherry", "#9A5A3C"), n("maple", "#DDBF97"),
  n("white", "#F2F1ED"), n("black", "#26272A"), n("grey", "#9A9DA1", "gr[ae]y"), n("blue", "#4C6E94"), n("green", "#5E7F67"), n("red", "#9C4138"), n("brown", "#6E4F3A"), n("pink", "#D9A5A8"), n("yellow", "#E2C766"), n("orange", "#CC7A45"), n("purple", "#7B6791", "purple|lavender|lilac"), n("gold", "#BD9B5C"),
];
type Said = { at: number; end: number; hex: string };
/** Each colour a text names and where, in the order it names them. "Dark" and "light" before a colour belong to it. */
export function coloursNamed(text: string): Said[] {
  let rest = text;
  const found: Said[] = [];
  for (const c of COLOURS) {
    const m = c.words.exec(rest);
    if (!m) continue;
    const end = m.index + m[0].length, tone = /\b(dark|deep|light|pale|pastel) $/i.exec(rest.slice(0, m.index)), at = tone ? tone.index : m.index;
    found.push({ at, end, hex: tone ? toned(c.hex, /dark|deep/i.test(tone[1]!) ? -0.35 : 0.4) : c.hex });
    rest = rest.slice(0, at) + "#".repeat(end - at) + rest.slice(end);
  }
  return found.sort((x, y) => x.at - y.at);
}
export const coloursIn = (text: string): string[] => coloursNamed(text).map((f) => f.hex);
const toned = (hex: string, by: number) => `#${rgb(hex).map((c) => Math.round(c + ((by > 0 ? 255 : 0) - c) * Math.abs(by)).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
/** The nearest named colour, for a colour that came as a code. */
export function colourName(hex: string, among: readonly Named[] = COLOURS): string {
  const [r, g, b] = rgb(hex);
  const off = (c: Named) => { const [x, y, z] = rgb(c.hex); return 2 * (x - r) ** 2 + 4 * (y - g) ** 2 + 3 * (z - b) ** 2; };
  return among.reduce((best, c) => (off(c) < off(best) ? c : best)).name;
}
export const WOODS = COLOURS.filter((c) => /walnut|teak|oak|ash|wenge|cherry|maple|^white|^black|^grey/.test(c.name));

/* ---------- What a room has ---------- */

/** Rooms that usually get tiles; drawn with the style's tile colour until the customer chooses. */
export const WET_ROOMS: DesignRoom["type"][] = ["BATHROOM", "KITCHEN", "UTILITY", "BALCONY"];

/** Every colour, size and shine of a finish, with the usual ones where it says nothing. */
export function fullFinish(f: SurfaceFinish): Required<SurfaceFinish> & { colours: [string, string, string] } {
  const k = finishKind(f.finishId) ?? FINISHES.paint, [main, second, grout] = f.colours ?? [];
  // One colour named: patterns that need two keep their second, the others vary the first.
  const two = k.colours[0] !== k.colours[1];
  return { finishId: f.finishId, colours: [main ?? k.colours[0], second ?? (two ? k.colours[1] : main ?? k.colours[1]), grout ?? k.colours[2]], sizeMm: f.sizeMm ?? k.sizeMm, shine: f.shine ?? k.shine };
}
/** The finish to draw: the customer's, or the style's floor and plain walls. */
export function surfaceOf(room: DesignRoom, part: SurfacePart, palette: { floor: string; tile: string }): { finish: SurfaceFinish; chosen: boolean } {
  const own = room.surfaces?.[part];
  if (own) return { finish: own, chosen: true };
  if (part === "walls") return { finish: { finishId: "paint" }, chosen: false };
  return { finish: WET_ROOMS.includes(room.type) ? { finishId: "tile-square", colours: [palette.tile] } : { finishId: "wood-plank", colours: [palette.floor] }, chosen: false };
}

const PLAIN_COLOUR: FinishPattern[] = ["PLAIN", "PLANK", "HERRINGBONE", "GRID", "METRO", "MARBLE", "SLAB", "LEDGE", "TERRAZZO"];
/** "White marble, 800 mm, polished". */
export function finishText(f: SurfaceFinish): string {
  const k = finishKind(f.finishId);
  if (!k) return "Unknown finish";
  const [main, second] = fullFinish(f).colours, name = colourName(main, k.material === "WOOD" ? WOODS : COLOURS), other = colourName(second);
  const colour = PLAIN_COLOUR.includes(k.pattern) || other === name ? name : `${name} and ${other}`;
  const words = k.material === "WOOD" ? (k.pattern === "PLANK" ? `${colour} planks` : `${colour} herringbone`) : `${colour} ${k.name}`;
  const more = [k.pattern === "PLAIN" || k.material === "WOOD" || k.pattern === "LEDGE" ? null : `${(f.sizeMm ?? k.sizeMm).toLocaleString("en-IN")} mm`, f.shine === undefined ? null : f.shine >= 0.7 ? "polished" : f.shine <= 0.15 ? "matt" : "satin"].filter(Boolean);
  const text = [words, ...more].join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What is wrong with a finish, in plain words, or null. */
export function finishProblem(f: SurfaceFinish, part: SurfacePart, room: string): string | null {
  const k = finishKind(f.finishId);
  if (!k) return `${room}: the Studio does not know the finish “${f.finishId}”.`;
  if (part === "floor" && k.material === "PAINT") return `${room}: paint is for walls. Choose wood, tiles or stone for the floor.`;
  if (f.colours && (f.colours.length < 1 || f.colours.length > 3 || f.colours.some((c) => !/^#[0-9a-f]{6}$/i.test(c)))) return `${room}: a finish has one to three colours.`;
  if (f.sizeMm !== undefined && !(Number.isInteger(f.sizeMm) && f.sizeMm >= SURFACE_LIMITS.sizeMin && f.sizeMm <= SURFACE_LIMITS.sizeMax)) return `${room}: a tile or plank is between ${SURFACE_LIMITS.sizeMin} mm and ${SURFACE_LIMITS.sizeMax / 1000} m wide.`;
  if (f.shine !== undefined && !(f.shine >= 0 && f.shine <= 1)) return `${room}: shine is between 0 and 1.`;
  return null;
}

/** Rooms by what their customer chose for one part, in plan order. */
export function chosenSurfaces(data: DesignData, part: SurfacePart): { finish: SurfaceFinish; text: string; rooms: DesignRoom[] }[] {
  const by = new Map<string, { finish: SurfaceFinish; text: string; rooms: DesignRoom[] }>();
  for (const r of data.rooms) {
    const finish = r.surfaces?.[part];
    if (!finish) continue;
    const key = JSON.stringify(fullFinish(finish)), g = by.get(key) ?? { finish, text: finishText(finish), rooms: [] };
    g.rooms.push(r);
    by.set(key, g);
  }
  return [...by.values()];
}
