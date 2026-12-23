/**
 * From a parts list to quotes (SSOT 137.4, 137.10). The customer chooses a trade and the parts; approved vendors of that
 * trade quote on them through the same requests, quotes and projects as repairs (vendors.ts).
 *
 * Vendors get what they need to price the work: names, counts, sizes, finishes, rooms, the city and the kind of home.
 * They do not get the floor plan (a home's layout is security-sensitive, SSOT 59), the design's name, the customer or
 * the platform estimate. The platform stays neutral: any approved vendor of the trade can be asked, none is promoted.
 */
import type { PricedLine } from "./design-parts.ts";
import { sumRanges, type InrRange } from "./trust.ts";
import { looksLikeContact, SERVICE_CATEGORIES, type ServiceCategory, type SharedPart } from "./vendors.ts";

/** A quote has at most 20 lines, so a request has at most 20 parts. */
export const MAX_QUOTE_PARTS = 20;

/** Bought in a shop, not made or fitted by one of our trades. */
const BOUGHT = new Set(["FRIDGE", "WASHING_MACHINE", "PLANT", "TV"]);
const PLUMBING = new Set(["TOILET", "BASIN", "SHOWER", "BATHTUB"]);
const SOFT = new Set(["SOFA", "ARMCHAIR", "RUG"]);

/** Whether a trade can quote on a part. Interior works take on everything that is made or fitted. */
function doneBy(trade: ServiceCategory, l: PricedLine): boolean {
  if (l.kind === "OWNED" || l.product || (l.part && BOUGHT.has(l.part))) return false;
  if (trade === "Interior works") return true;
  if (l.kind === "LIGHT") return trade === "Electrical";
  if (trade === "Painting") return l.part === "WALL_PAINT";
  if (trade === "Plumbing") return l.part !== null && PLUMBING.has(l.part);
  if (trade === "Carpentry") return l.kind === "FURNITURE" && !(l.part && (PLUMBING.has(l.part) || SOFT.has(l.part)));
  return false;
}
export const linesForTrade = (lines: readonly PricedLine[], trade: ServiceCategory): PricedLine[] => lines.filter((l) => doneBy(trade, l));
/** The trades that can quote on something in this design. */
export const tradesFor = (lines: readonly PricedLine[]): ServiceCategory[] => SERVICE_CATEGORIES.filter((t) => lines.some((l) => doneBy(t, l)));

export type DesignQuoteInput = { version: number; category: ServiceCategory; partIds: string[]; city: string; note: string; consent: boolean };

export function designQuoteProblems(input: DesignQuoteInput, lines: readonly PricedLine[]): string[] {
  const problems: string[] = [], can = linesForTrade(lines, input.category);
  if (!input.consent) problems.push("Agree to share these parts, the city and the kind of home with up to five approved makers.");
  if (!input.partIds.length) problems.push("Choose at least one part.");
  if (input.partIds.length > MAX_QUOTE_PARTS) problems.push(`Choose at most ${MAX_QUOTE_PARTS} parts for one request.`);
  if (input.partIds.some((id) => !can.some((l) => l.id === id))) problems.push(`Some of these parts are not ${input.category.toLowerCase()} work in this version of the design. Choose them again.`);
  if (input.city.trim().length < 2) problems.push("Say which city the home is in.");
  if (input.note.length > 1000) problems.push("Keep the note under 1,000 characters.");
  const chosen = can.filter((l) => input.partIds.includes(l.id));
  if ([input.note, ...chosen.flatMap((l) => [l.name, l.finish ?? "", ...l.rooms])].some(looksLikeContact)) problems.push("Leave out phone numbers and e-mail addresses: makers get your contact only when you accept a quote.");
  return problems;
}

export const sharedPart = (l: PricedLine): SharedPart => ({ name: l.name, quantity: l.quantity, unit: l.unit, size: l.size, finish: l.finish, rooms: l.rooms, note: l.note });

/** "Carpentry: wardrobe, TV unit and 2 more". */
export function requestTitle(trade: ServiceCategory, parts: readonly SharedPart[]): string {
  const names = [...new Set(parts.map((p) => p.name))], shown = names.slice(0, 2), more = names.length - shown.length;
  return `${trade}: ${more ? `${shown.join(", ")} and ${more} more` : shown.join(" and ")}`.slice(0, 140);
}

/** One part in a line: "2 × Wardrobe, 1,300 × 600 × 2,100 mm, white matte (Bedroom 2)". Also the vendor's suggested quote line. */
export function partText(p: SharedPart): string {
  const mm = (n: number) => n.toLocaleString("en-IN");
  const what = p.unit === "piece" ? `${p.quantity} × ${p.name}` : `${p.name}, ${p.quantity.toLocaleString("en-IN")} sq ft`;
  const size = p.size ? `, ${mm(p.size.width)} × ${mm(p.size.depth)} × ${mm(p.size.height)} mm` : "";
  const rooms = p.rooms.length > 3 ? `${p.rooms.length} rooms` : p.rooms.join(", ");
  return `${what}${size}${p.finish ? `, ${p.finish}` : ""}${rooms ? ` (${rooms})` : ""}`.slice(0, 200);
}

/** The estimate to compare quotes with: only when every chosen part has one, because half an estimate misleads. */
export function estimateForParts(lines: readonly PricedLine[]): { range: InrRange; basis: string } | null {
  const estimates = lines.flatMap((l) => (l.estimate ? [l.estimate] : []));
  if (!lines.length || estimates.length !== lines.length) return null;
  return { range: sumRanges(estimates.map((e) => e.range)), basis: `Platform estimate for ${lines.length} part${lines.length === 1 ? "" : "s"} from the cost library. Not a quote.` };
}
