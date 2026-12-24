/**
 * The colour or material of one piece of furniture, read from plain words ("a cream rug", "make the sofa dark green").
 * It is kept in the customer's own words. The drawings show its colour; what they cannot show is said, never dropped.
 */
import { looksOf, type Taking } from "./design-style.ts";
import { coloursNamed } from "./design-surfaces.ts";
import type { ItemType } from "./design.ts";

const MATERIAL = /\b(leather(?:ette)?|velvet|linen|cotton|wool(?:len)?|jute|suede|silk|rattan|cane|wicker|bamboo|marble|granite|glass|metal|steel|brass|copper|plywood|laminate|veneer|acrylic|solid wood|wood(?:en)?|striped?|stripes|checked|patterned|printed|floral|matte?|glossy?)\b/gi;
type Span = { at: number; end: number };

/** Every colour and material in a text, as one phrase; `at` and `end` are where it stands. Null when there is none. */
export function finishIn(text: string): (Span & { text: string; spans: Span[] }) | null {
  const spans: Span[] = [...coloursNamed(text), ...[...text.matchAll(MATERIAL)].map((m) => ({ at: m.index, end: m.index + m[0].length }))].sort((a, b) => a.at - b.at || b.end - a.end).filter((s, i, all) => !all.slice(0, i).some((o) => o.end > s.at));
  if (!spans.length) return null;
  const words = spans.map((s, i) => {
    const said = text.slice(s.at, s.end).toLowerCase(), between = i ? text.slice(spans[i - 1]!.end, s.at) : "";
    return `${i ? (/^\s*(and|&|,)\s*$/i.test(between) ? " and " : " ") : ""}${said}`;
  });
  return { at: spans[0]!.at, end: spans.at(-1)!.end, text: words.join("").slice(0, 80), spans };
}

/** Kinds that look one way in every drawing. */
const drawn = (type: ItemType): Taking => looksOf(type);
/** What the plan and 3D will not show of this finish, as a sentence; null when they show all of it. */
export function notDrawn(type: ItemType, name: string, finish: string): string | null {
  const colours = coloursNamed(finish), materials = (finish.match(MATERIAL) ?? []).filter((m) => !/^(wood(en)?|solid wood|matte?)$/i.test(m)).map((m) => m.toLowerCase());
  if (drawn(type) === "none") return `The drawings show every ${name} the same way, so “${finish}” is saved for the parts list only.`;
  const more = [...(colours.length > 1 ? ["only the first colour"] : []), ...(materials.length ? [`${colours.length ? "the colour" : "the usual colour"}, not “${materials.join(", ")}”`] : [])];
  return more.length ? `The drawings show ${more.join(" and ")}. The parts list keeps “${finish}”.` : null;
}
