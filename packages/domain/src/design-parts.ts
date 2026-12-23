/**
 * Parts list and indicative cost of a design (SSOT 137.4, 137.10, 14). Quantities come from the saved design; prices
 * only from the cost library, where every rate has a source, a date, assumptions and exclusions.
 *
 * - A part without a rate says so and is left out of the total. Nothing is priced by guesswork, and the total says how
 *   many parts it covers.
 * - What the customer already owns is listed and costs nothing.
 * - Redoing floors and walls is a choice the design does not make, so surfaces have their own total.
 * - An estimate is a range, not a quote. The list names no seller (SSOT 137.10: neutral).
 */
import { priceNote, type ShownPrice, type ShownProduct } from "./catalog.ts";
import { estimateFromItem, rateForPart, type CostItem, type CostUnit, type DesignPart, type LibraryEstimate } from "./cost-library.ts";
import { fitText } from "./design-modules.ts";
import { FIXTURES, kelvinName } from "./design-lights.ts";
import { chosenSurfaces, finishKind, WET_ROOMS } from "./design-surfaces.ts";
import { designLabels, openingsAt, roomAreaM2, type DesignData } from "./design.ts";
import { sumRanges, type InrRange } from "./trust.ts";

export type PartLine = {
  id: string;
  kind: "FURNITURE" | "SURFACE" | "LIGHT" | "OWNED";
  /** Null for items named freely: only a maker can price those. */
  part: DesignPart | null;
  name: string;
  /** Pieces for furniture; square feet for surfaces. */
  quantity: number;
  unit: "piece" | "sq ft";
  size: { width: number; depth: number; height: number } | null;
  finish: string | null;
  rooms: string[];
  note: string | null;
  /** A real product the customer chose: bought from its seller, not quoted by a maker. */
  product: string | null;
};
export type PricedLine = PartLine & { estimate: LibraryEstimate | null; /** What someone was told this product costs: never an estimate or a quote (catalog.ts). */ seen: (ShownPrice & { seller: ShownProduct["seller"] }) | null };
export type PartsTotal = { range: InrRange | null; priced: number; lines: number };
export type PartsList = {
  lines: PricedLine[];
  furniture: PartsTotal;
  surfaces: PartsTotal;
  /** Sizes are not all measured, so quantities are indicative only (SSOT 137.6). */
  approximate: boolean;
  city: string | null;
};

const FT = 304.8;
const SQFT_PER_M2 = 10.7639;
const one = (n: number) => Math.round(n * 10) / 10;
/** Usual heights, for the wall area a door or window takes off and for rooms whose height is not known. */
const OPENING_HEIGHT = { DOOR: 2100, OPENING: 2100, WINDOW: 1200 } as const;
const USUAL_CEILING = 2900;

/** What the design needs, from the design itself: like items together, then the surfaces. */
export function designParts(data: DesignData): PartLine[] {
  const rooms = new Map(data.rooms.map((r) => [r.id, r]));
  const lines = new Map<string, PartLine>();
  for (const i of data.items) {
    const inside = fitText(data, i);
    const key = [i.status, i.type, i.name.toLowerCase(), i.width, i.depth, i.height, i.finish?.toLowerCase() ?? "", inside ?? "", i.product ? `${i.product.id}/${i.product.variantId}` : ""].join("|"), room = rooms.get(i.roomId)?.name;
    const line = lines.get(key) ?? { id: i.id, kind: i.status === "EXISTING" ? "OWNED" : "FURNITURE", part: i.type === "OTHER" ? null : i.type, name: i.name, quantity: 0, unit: "piece", size: { width: i.width, depth: i.depth, height: i.height }, finish: i.finish, rooms: [], note: inside, product: i.product?.id ?? null } satisfies PartLine;
    line.quantity++;
    if (room && !line.rooms.includes(room)) line.rooms.push(room);
    lines.set(key, line);
  }
  const surface = (part: "FLOOR" | "TILE_FLOOR" | "WALL_PAINT", name: string, among: DesignData["rooms"], area: (r: DesignData["rooms"][number]) => number, note: string | null): PartLine[] => {
    const quantity = one(among.reduce((s, r) => s + area(r), 0) * SQFT_PER_M2);
    return quantity > 0 ? [{ id: `surface-${part.toLowerCase()}`, kind: "SURFACE", part, name, quantity, unit: "sq ft", size: null, finish: null, rooms: among.map((r) => r.name), note, product: null }] : [];
  };
  const wall = (r: DesignData["rooms"][number]) => {
    const height = r.ceilingHeight ?? USUAL_CEILING;
    const holes = openingsAt(data, r).reduce((s, o) => s + o.width * Math.min(height, OPENING_HEIGHT[o.kind]), 0);
    return Math.max(0, (2 * (r.width + r.depth) * height - holes) / 1_000_000);
  };
  const open = data.rooms.filter((r) => !r.surfaces?.floor), dry = open.filter((r) => !WET_ROOMS.includes(r.type)), tiled = open.filter((r) => WET_ROOMS.includes(r.type)), painted = data.rooms.filter((r) => !r.surfaces?.walls && r.type !== "BATHROOM" && r.type !== "BALCONY");
  /** What the customer chose, one line for each finish. The library's rates are for ordinary wood floors, tiles and paint; stone and wall cladding have none, so they show no price rather than a wrong one. */
  const chosen = (["floor", "walls"] as const).flatMap((on) => chosenSurfaces(data, on).map(({ finish, text, rooms: among }, i): PartLine => {
    const material = finishKind(finish.finishId)?.material, part = on === "floor" ? (material === "WOOD" ? "FLOOR" as const : material === "TILE" ? "TILE_FLOOR" as const : null) : material === "PAINT" ? "WALL_PAINT" as const : null;
    const kind = material === "PAINT" ? "Wall paint" : `${on === "floor" ? "Floor" : "Wall"} ${material === "WOOD" ? (on === "floor" ? "wood" : "panelling") : material === "TILE" ? "tiles" : "stone"}`;
    return { id: `surface-${on}-${finish.finishId}-${i + 1}`, kind: "SURFACE", part, name: kind, quantity: one(among.reduce((s, r) => s + (on === "floor" ? roomAreaM2(r) : wall(r)), 0) * SQFT_PER_M2), unit: "sq ft", size: null, finish: text, rooms: among.map((r) => r.name), note: on === "floor" ? "Floor area only; makers add some for cutting." : "Walls only, less the doors and windows on the plan.", product: null };
  }));
  const lights = new Map<string, PartLine>();
  for (const l of data.lights ?? []) {
    const key = `light-${l.fixture.toLowerCase()}-${l.kelvin}`, f = FIXTURES[l.fixture], name = rooms.get(l.roomId)?.name;
    const line = lights.get(key) ?? { id: key, kind: "LIGHT", part: null, name: f.name.charAt(0).toUpperCase() + f.name.slice(1), quantity: 0, unit: "piece", size: null, finish: `${kelvinName(l.kelvin)} ${l.kelvin.toLocaleString("en-IN")} K`, rooms: [], note: `${l.fixture === "STRIP" ? "Around the ceiling. " : ""}The look only: an electrician plans the wiring.`, product: null } satisfies PartLine;
    line.quantity++;
    if (name && !line.rooms.includes(name)) line.rooms.push(name);
    lights.set(key, line);
  }
  const guessed = painted.some((r) => r.ceilingHeight === null) ? " A 2.9 m ceiling is used where the height is not known." : "";
  return [
    ...[...lines.values()].sort((a, b) => Number(a.kind === "OWNED") - Number(b.kind === "OWNED")),
    ...lights.values(),
    ...chosen,
    ...surface("FLOOR", "Flooring", dry, roomAreaM2, "Floor area only; makers add some for cutting."),
    ...surface("TILE_FLOOR", "Floor tiles", tiled, roomAreaM2, "Floor area only; makers add some for cutting."),
    ...surface("WALL_PAINT", "Wall paint", painted, wall, `Walls only, less the doors and windows on the plan.${guessed}`),
  ];
}

/** The quantity in the unit a rate uses: pieces, feet of width, or square feet of front. */
export function quantityIn(line: PartLine, unit: CostUnit): number | null {
  if (unit === line.unit) return line.quantity;
  if (!line.size || line.unit !== "piece") return null;
  if (unit === "running ft") return one((line.size.width / FT) * line.quantity);
  if (unit === "sq ft") return one(((line.size.width / FT) * line.size.height) / FT * line.quantity);
  return null;
}

/** Prices the parts with the library's rates. `city` null: only rates for every city are used. */
export function pricedParts(data: DesignData, rates: CostItem[], city: string | null, products: readonly Pick<ShownProduct, "id" | "price" | "seller">[] = []): PartsList {
  const lines = designParts(data).map((line): PricedLine => {
    const rate = line.kind === "OWNED" || !line.part || line.product ? null : rateForPart(rates, line.part, city ?? "");
    const quantity = rate && quantityIn(line, rate.unit);
    const estimate = rate && quantity ? estimateFromItem(rate, quantity, city ?? "", 100) : null;
    const chosen = line.product && line.kind !== "OWNED" ? products.find((p) => p.id === line.product) : undefined;
    return { ...line, seen: chosen?.price ? { ...chosen.price, seller: chosen.seller } : null, estimate: estimate && "range" in estimate ? estimate : null };
  });
  const total = (kind: PartLine["kind"]): PartsTotal => {
    const all = lines.filter((l) => l.kind === kind), priced = all.flatMap((l) => (l.estimate ? [l.estimate.range] : l.seen ? [{ min: l.seen.amountInr * l.quantity, max: l.seen.amountInr * l.quantity }] : []));
    return { range: priced.length ? sumRanges(priced) : null, priced: priced.length, lines: all.length };
  };
  return { lines, furniture: total("FURNITURE"), surfaces: total("SURFACE"), approximate: designLabels(data).includes("APPROXIMATE"), city };
}

/** The list as a spreadsheet file (CSV). Cells that start like a formula are made plain text. */
export function partsCsv(list: PartsList, title: string, date: string): string {
  const cell = (v: string | number | null) => {
    const s = v === null ? "" : typeof v === "number" ? String(v) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const kind = { FURNITURE: "To buy or make", SURFACE: "Surface, if redone", LIGHT: "Light", OWNED: "Already yours" } as const;
  const rows: (string | number | null)[][] = [
    ["Design", title], ["Date", date], ["Note", `Conceptual design. Estimates are ranges, not quotes.${list.approximate ? " Sizes are not all measured: confirm on site before ordering." : ""}`], [],
    ["Kind", "Part", "Quantity", "Unit", "Width mm", "Depth mm", "Height mm", "Finish", "Rooms", "Estimate low INR", "Estimate high INR", "Basis"],
    ...list.lines.map((l) => [kind[l.kind], l.name, l.quantity, l.unit, l.size?.width ?? null, l.size?.depth ?? null, l.size?.height ?? null, l.finish, l.rooms.join("; "), l.estimate?.range.min ?? (l.seen ? l.seen.amountInr * l.quantity : null), l.estimate?.range.max ?? (l.seen ? l.seen.amountInr * l.quantity : null), l.estimate?.basis ?? (l.seen ? priceNote(l.seen) : null) ?? (l.kind === "OWNED" ? "" : ["No price yet.", l.note].filter(Boolean).join(" "))]),
  ];
  return `\uFEFF${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}
