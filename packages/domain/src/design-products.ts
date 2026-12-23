/**
 * Real products in the Design Studio's chat (studio-3d-plan phase 3): "show me grey sofas under 50,000". The fixed rules
 * read what is asked; the catalogue is searched; each product is tried in the design by the same editor as every other
 * change, so "fits" is always true. Choosing one is an ordinary change with an ordinary version. No AI model picks or
 * ranks products (SSOT 137.10: neutral).
 */
import type { ProductSearch, ProductType, ShownProduct } from "./catalog.ts";
import { createDesignEditor, homeRooms, lower } from "./design-editor.ts";
import { itemTypesIn, tvSize } from "./design-requests.ts";
import { coloursIn } from "./design-surfaces.ts";
import { ROOM_WORDS } from "./design-words.ts";
import { ITEM_TYPES, type DesignData, type DesignPatchOp } from "./design.ts";
import { mayAskForProducts } from "./product-ask.ts";

export type ProductAsk = {
  /** One search for each kind meant: "beds" is three. */
  searches: (ProductSearch & { type: ProductType })[];
  /** Smallest width that still answers the question ("a 55 inch TV"). */
  minWidth: number | null;
  /** The item to replace, or the room to put it in; both null: the first room where such an item belongs. */
  itemId: string | null;
  roomId: string | null;
  /** What is being looked for, in words. */
  name: string;
};

const LIMIT = String.raw`(?:under|below|less than|within|up to|upto|max(?:imum)?|at most|not more than|budget(?: of)?)`;
const LENGTH = new RegExp(String.raw`\b${LIMIT} (\d+(?:\.\d+)?) ?(mm|cm|met(?:er|re)s?|m|ft|feet|foot|inch(?:es)?)\b`, "i");
const MONEY = new RegExp(String.raw`\b${LIMIT} (?:rs\.? ?|inr ?|₹ ?)?(\d[\d,]*(?:\.\d+)?) ?(k|thousand|lakhs?|lacs?)?\b(?! ?(?:mm|cm|m|met|ft|feet|foot|inch))`, "i");
const PER = (u: string) => (u === "mm" ? 1 : u === "cm" ? 10 : u.startsWith("m") ? 1000 : u.startsWith("f") ? 304.8 : 25.4);

/** What the message looks for; null when it is not about finding products; a question when it cannot be told. */
export function readProductAsk(data: DesignData, message: string, opts: { selectedId?: string | null } = {}): ProductAsk | { question: string } | null {
  const text = message.split(/\s+/).filter(Boolean).join(" ").replace(/₹ ?/g, "₹");
  if (!mayAskForProducts(text)) return null;
  const chosen = data.items.find((i) => i.id === opts.selectedId) ?? null, said = itemTypesIn(text);
  const about = said.length ? null : /\b(this|it|that|these|one|ones|options|alternatives?|replace(ment)?|real)\b/i.test(text) ? chosen : null;
  const types = (said.length ? said : about ? [about.type] : []).filter((t): t is ProductType => t !== "OTHER");
  if (!types.length) return /\b(products?|furniture|brands?|catalogue|catalog)\b/i.test(text) ? { question: "What kind of furniture shall I look for? For example “show me real sofas under ₹50,000”, or choose an item on the plan and ask for real options." } : null;
  const s = text.toLowerCase(), named = data.rooms.filter((r) => s.includes(r.name.toLowerCase())), kind = named.length ? null : ROOM_WORDS.find(([, re]) => re.test(text.replace(/\bbed(?!room)/gi, "")))?.[0], rooms = named.length ? named : data.rooms.filter((r) => r.type === kind);
  if (kind && rooms.length > 1 && !(chosen && types.includes(chosen.type as ProductType))) return { question: `Which room is it for: ${rooms.map((r) => r.name).join(" or ")}?` };
  const add = /\b(add|another|extra|one more|new)\b/i.test(text), there = data.items.filter((i) => types.includes(i.type as ProductType) && i.status === "PROPOSED" && (!rooms.length || rooms.some((r) => r.id === i.roomId)));
  const target = add ? null : chosen && types.includes(chosen.type as ProductType) ? chosen : there.length === 1 ? there[0]! : null, name = lower(said.length > 1 ? (/^BED/.test(said[0]!) ? "Bed" : "Table") : ITEM_TYPES[types[0]!].name);
  if (!target && !add && there.length > 1) {
    const where = [...new Set(there.map((i) => data.rooms.find((r) => r.id === i.roomId)?.name))];
    return { question: where.length > 1 ? `Which ${name} would you like to replace: the one in ${where.join(" or ")}? You can also click it on the plan.` : `There are ${there.length} of these in ${where[0]}. Click the one to replace on the plan, then ask again.` };
  }
  const length = LENGTH.exec(text), money = MONEY.exec(length ? text.replace(length[0], " ") : text), unit = money?.[2]?.toLowerCase(), price = money ? Math.round(Number(money[1]!.replace(/,/g, "")) * (unit?.startsWith("l") ? 100_000 : unit ? 1000 : 1)) : null;
  const tv = types[0] === "TV" ? tvSize(text) : null, colour = coloursIn(named.reduce((t, r) => t.replace(new RegExp(r.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), " "), text))[0] ?? null;
  const city = /\b(?:in|at|near|around) (\p{Lu}[\p{L}]+(?: \p{Lu}[\p{L}]+)?)\b/u.exec(text)?.[1] ?? null, isRoom = city !== null && (data.rooms.some((r) => r.name.toLowerCase().startsWith(city.toLowerCase())) || ROOM_WORDS.some(([, re]) => re.test(city)));
  const maxWidth = tv ? Math.round(tv.width * 1.05) : length ? Math.round(Number(length[1]) * PER(length[2]!.toLowerCase())) : null;
  return {
    searches: (target && said.length > 1 && !/^BED/.test(target.type) ? [target.type as ProductType] : types).map((type) => ({ type, ...(maxWidth ? { maxWidth } : {}), ...(price ? { maxPriceInr: price } : {}), ...(colour ? { colour } : {}), ...(city && !isRoom ? { city } : {}) })),
    minWidth: tv ? Math.round(tv.width * 0.95) : null, itemId: target?.id ?? null, roomId: target ? null : rooms[0]?.id ?? null, name,
  };
}

export type ProductChoice = { ops: DesignPatchOp[]; done: string; notes: string } | { problem: string };
/** The change that puts a product in the design, or why it does not fit. Nothing is saved here. */
export function chooseProduct(data: DesignData, product: Pick<ShownProduct, "id" | "type" | "name" | "width" | "depth" | "height" | "variants">, variantId: string, at: Pick<ProductAsk, "itemId" | "roomId">): ProductChoice {
  const ed = createDesignEditor(data), item = data.items.find((i) => i.id === at.itemId) ?? null, room = data.rooms.filter((r) => r.id === at.roomId);
  const ok = ed.useProduct(product, variantId, item, room.length ? room : homeRooms(data, product.type));
  return ok ? { ops: ed.ops, done: ed.done.join(" "), notes: ed.notes.join(" ") } : { problem: ed.notes[0] ?? `${product.name} does not fit.` };
}

export type ProductOffer = { product: ShownProduct; variantId: string };
/** The products that fit where they would go, in the order the catalogue gave them, and how many did not. The colour asked for comes first. */
export function productOffers(data: DesignData, ask: ProductAsk, found: readonly ShownProduct[], nearest: (p: ShownProduct) => string): { offers: ProductOffer[]; tooBig: number } {
  const sized = found.filter((p) => !ask.minWidth || p.width >= ask.minWidth), offers = sized.map((product) => ({ product, variantId: nearest(product) })).filter((o) => "ops" in chooseProduct(data, o.product, o.variantId, ask));
  return { offers, tooBig: sized.length - offers.length };
}
