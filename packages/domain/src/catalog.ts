/**
 * Product catalogue (studio-3d-plan phase 3): furniture the Design Studio can show by its real size.
 *
 * Rules, in short:
 * - Nothing is shown to customers until a person published it, and publishing needs real sizes with their source and the
 *   right to show it, with proof kept.
 * - Free or owned sources only (owner, 23 Dec 2026): CC0, CC BY with credit, our own work, or a brand's written
 *   permission. Paid "royalty-free" licences are not accepted: the Studio sends 3D files to the customer's browser,
 *   which many of them forbid.
 * - A brand's name needs that brand's written permission. A model's licence does not cover the brand.
 * - A price is what someone was told on a day in a city, never a quote. After 90 days it is not shown until checked again.
 * - Results follow what was asked: fit, price, then name. Nothing is promoted (SSOT 137.10, 137.14: neutral).
 */
import { sizeSlack } from "./glb.ts";
import { ITEM_TYPES, ITEM_TYPE_KEYS, type ItemType } from "./design.ts";
import { sameData } from "./same.ts";
import { todayInIndia } from "./format.ts";

export type ProductType = Exclude<ItemType, "OTHER">;
export const PRODUCT_TYPES = ITEM_TYPE_KEYS.filter((t) => t !== "OTHER") as ProductType[];
/** DRAFT: being written. REVIEW: waiting to be checked. PUBLISHED: customers may see it. RETIRED: kept, never shown to choose. */
export const PRODUCT_STATUSES = ["DRAFT", "REVIEW", "PUBLISHED", "RETIRED"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export const productStatusLabel: Record<ProductStatus, string> = { DRAFT: "Draft", REVIEW: "To check", PUBLISHED: "Published", RETIRED: "Retired" };

export const RIGHTS = {
  CC0: { label: "CC0 (free for any use)", link: true, credit: false },
  CC_BY: { label: "CC BY (free, with credit)", link: true, credit: true },
  OWN_WORK: { label: "Made by us or for us", link: false, credit: false },
  BRAND_PERMISSION: { label: "Written permission from the brand", link: false, credit: false },
} as const;
export type RightsBasis = keyof typeof RIGHTS;
export const RIGHTS_KEYS = Object.keys(RIGHTS) as RightsBasis[];

export type ProductRights = {
  basis: RightsBasis;
  /** Who made the model or gave the permission. */
  author: string;
  /** The page it came from; required for CC0 and CC BY. */
  sourceUrl: string | null;
  /** Where the proof is kept: a saved page, a signed letter. For staff only. */
  proof: string;
  /** YYYY-MM-DD the licence or permission was checked. */
  checkedOn: string;
  /** YYYY-MM-DD a permission ends; null when it does not. */
  endsOn: string | null;
};
export type ProductVariant = { id: string; name: string; /** #RRGGBB */ colour: string };
export type ProductPrice = { amountInr: number; /** null: the same everywhere. */ city: string | null; source: string; checkedOn: string };

export type ProductInput = {
  name: string;
  type: ProductType;
  /** Null for unbranded furniture. */
  brand: string | null;
  /** The real product, in millimetres. */
  width: number;
  depth: number;
  height: number;
  /** Where the sizes come from: "Brand size chart, Nov 2026", "Measured in the shop". */
  sizeSource: string;
  description: string;
  variants: ProductVariant[];
  prices: ProductPrice[];
  /** Where to buy it. Null: not for sale through anyone we know. */
  seller: { name: string; url: string | null } | null;
  rights: ProductRights;
};
/** One prepared 3D file, as the server stored and checked it. */
export type ModelFile = { key: string; bytes: number; sha256: string };
/** The 3D model of a product: the same shape for phones and computers, with smaller or larger pictures. */
export type ProductModel = {
  phone: ModelFile; full: ModelFile;
  /** Millimetres, measured from the file itself. */
  width: number; depth: number; height: number; triangles: number; materials: string[];
  /** The material that takes the other colours. The first colour is the model as it is. Null: it comes in one colour. */
  colourPart: string | null;
  /** Staff only. */
  sourceName: string; addedAt: string; addedBy: string;
};
export type Product = ProductInput & { model?: ProductModel | null; id: string; status: ProductStatus; createdAt: string; createdBy: string; updatedAt: string; updatedBy: string; publishedAt: string | null; publishedBy: string | null; /** Why it was sent back or retired. */ note: string | null };

export const PRICE_DAYS = 90;
export const PRODUCT_LIMITS = { variants: 20, prices: 40 } as const;

const DAY = 86_400_000;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0, 10) === s;
const isWeb = (s: string) => { try { return ["https:", "http:"].includes(new URL(s).protocol); } catch { return false; } };

/** What is wrong with an entry as written, whatever its status. `today`: YYYY-MM-DD. */
export function productProblems(p: ProductInput, today: string): string[] {
  const out: string[] = [];
  if (p.name.trim().length < 3) out.push("Give the product a name.");
  if (!PRODUCT_TYPES.includes(p.type)) out.push("Choose what kind of furniture it is.");
  for (const [k, v] of [["width", p.width], ["depth", p.depth], ["height", p.height]] as const) if (!Number.isInteger(v) || v < 10 || v > 8000) out.push(`The ${k} is between 10 mm and 8 m, in whole millimetres.`);
  if (!p.variants.length) out.push("Add at least one colour or fabric.");
  if (p.variants.length > PRODUCT_LIMITS.variants) out.push(`A product can have up to ${PRODUCT_LIMITS.variants} colours.`);
  if (p.variants.some((v) => !v.name.trim() || !/^#[0-9a-f]{6}$/i.test(v.colour))) out.push("Every colour needs a name and a colour to draw.");
  if (new Set(p.variants.map((v) => v.id)).size !== p.variants.length || new Set(p.variants.map((v) => v.name.trim().toLowerCase())).size !== p.variants.length) out.push("Two colours have the same name.");
  if (p.prices.length > PRODUCT_LIMITS.prices) out.push(`A product can have up to ${PRODUCT_LIMITS.prices} prices.`);
  for (const price of p.prices) {
    if (!Number.isInteger(price.amountInr) || price.amountInr < 1) out.push("A price is in whole rupees, more than zero.");
    if (price.source.trim().length < 3) out.push("Say where each price comes from, for example “Told by the dealer, Indore”.");
    if (!isDate(price.checkedOn) || price.checkedOn > today) out.push("Every price needs the day it was checked, not later than today.");
  }
  if (p.seller && (p.seller.name.trim().length < 2 || (p.seller.url !== null && !isWeb(p.seller.url)))) out.push("The seller needs a name, and a full web address if there is one.");
  if (p.rights.sourceUrl !== null && !isWeb(p.rights.sourceUrl)) out.push("The source needs a full web address (https://…).");
  if (p.rights.checkedOn && (!isDate(p.rights.checkedOn) || p.rights.checkedOn > today)) out.push("The licence check needs a day, not later than today.");
  if (p.rights.endsOn !== null && !isDate(p.rights.endsOn)) out.push("The day the permission ends is not a date.");
  return [...new Set(out)];
}

/** Why the 3D model does not go with the entry as it is now; the size may have changed since it was added. */
export function modelFit(p: Pick<ProductInput, "width" | "depth" | "height" | "variants">, m: Pick<ProductModel, "width" | "depth" | "height" | "materials" | "colourPart">): string[] {
  const out: string[] = [];
  if ((["width", "depth", "height"] as const).some((k) => Math.abs(m[k] - p[k]) > sizeSlack(p[k]))) out.push(`The 3D model is ${m.width} × ${m.depth} × ${m.height} mm, not the size of the product. Add the model again.`);
  if (m.colourPart !== null && !m.materials.includes(m.colourPart)) out.push("The part that takes the colours is not in the 3D model.");
  if (m.colourPart === null && p.variants.length > 1) out.push("The product has more than one colour: say which part of the 3D model takes the colour.");
  return out;
}
/** What is still missing before customers may see it. A 3D model is optional: without one the Studio draws a plain shape. */
export function publishProblems(p: ProductInput & { model?: ProductModel | null }, today: string): string[] {
  const out = productProblems(p, today), r = p.rights, kind = RIGHTS[r.basis];
  if (p.sizeSource.trim().length < 5) out.push("Say where the sizes come from: a brand's size chart, or measured by whom.");
  if (!kind) out.push("Choose the right to show it: CC0, CC BY, our own work, or a brand's written permission. Paid licences are not accepted for now.");
  if (r.author.trim().length < 2) out.push("Say who made the model or gave the permission.");
  if (kind?.link && !r.sourceUrl) out.push("Add the page the model came from.");
  if (r.proof.trim().length < 5) out.push("Say where the proof is kept: the saved licence page or the signed letter.");
  if (!isDate(r.checkedOn)) out.push("Add the day the licence was checked.");
  if (r.endsOn !== null && r.endsOn < today) out.push("The permission has ended.");
  if (p.brand?.trim() && r.basis !== "BRAND_PERMISSION") out.push("A brand's name needs that brand's written permission. Leave the brand out, or add the permission.");
  if (p.model) out.push(...modelFit(p, p.model));
  return [...new Set(out)];
}

export type ProductMove = "SUBMIT" | "PUBLISH" | "RETURN" | "RETIRE" | "REOPEN";
const MOVES: Record<ProductMove, { from: ProductStatus[]; to: ProductStatus; needs: "catalog.manage" | "catalog.publish"; note: boolean }> = {
  SUBMIT: { from: ["DRAFT"], to: "REVIEW", needs: "catalog.manage", note: false },
  PUBLISH: { from: ["REVIEW"], to: "PUBLISHED", needs: "catalog.publish", note: false },
  RETURN: { from: ["REVIEW"], to: "DRAFT", needs: "catalog.publish", note: true },
  RETIRE: { from: ["DRAFT", "REVIEW", "PUBLISHED"], to: "RETIRED", needs: "catalog.publish", note: true },
  REOPEN: { from: ["RETIRED"], to: "DRAFT", needs: "catalog.manage", note: false },
};
export const productMove = (move: ProductMove) => MOVES[move];
export const PRODUCT_MOVES = Object.keys(MOVES) as ProductMove[];
/** Moves a product on, or says why not. Sending for checking and publishing both need everything complete. */
export function moveProduct(p: Product, move: ProductMove, by: { name: string; at: string; note?: string }): { product: Product } | { problems: string[] } {
  const m = MOVES[move], note = by.note?.trim() ?? "";
  if (!m.from.includes(p.status)) return { problems: [`This product is ${productStatusLabel[p.status].toLowerCase()}, so that cannot be done now.`] };
  if (m.note && note.length < 5) return { problems: ["Say why, in a few words."] };
  if (move === "SUBMIT" || move === "PUBLISH") { const missing = publishProblems(p, todayInIndia(Date.parse(by.at))); if (missing.length) return { problems: missing }; }
  return { product: { ...p, status: m.to, note: m.note ? note : null, updatedAt: by.at, updatedBy: by.name, ...(move === "PUBLISH" ? { publishedAt: by.at, publishedBy: by.name } : {}) } };
}

const checkedPart = (p: ProductInput) => [p.name.trim(), p.type, p.brand?.trim() || null, p.width, p.depth, p.height, p.sizeSource.trim(), p.description.trim(), p.variants, p.rights];
/** Changes an entry. New prices or a new seller go live at once; anything else someone checked must be checked again. */
export function editProduct(p: Product, input: ProductInput, by: { name: string; at: string }): Product {
  const again = (p.status === "PUBLISHED" || p.status === "REVIEW") && !sameData(checkedPart(p), checkedPart(input));
  return { ...p, ...input, status: again ? "REVIEW" : p.status, updatedAt: by.at, updatedBy: by.name };
}

/** Adds, replaces or takes away the 3D model. Something customers see changed, so it is checked again. */
export function withModel(p: Product, model: ProductModel | null, by: { name: string; at: string }): Product {
  return { ...p, model, status: p.status === "PUBLISHED" ? "REVIEW" : p.status, updatedAt: by.at, updatedBy: by.name };
}

/* ---------- What customers see ---------- */

export type ShownPrice = { amountInr: number; city: string | null; source: string; checkedOn: string };
/**
 * The price to show in a city: that city's own first, then one for everywhere; the newest, and never older than 90 days.
 * Without a city: one for everywhere, or else the newest from any city, which the price then names.
 */
export function currentPrice(p: Pick<Product, "prices">, city: string | null, today: string): ShownPrice | null {
  const fresh = p.prices.filter((x) => x.checkedOn <= today && Date.parse(today) - Date.parse(x.checkedOn) <= PRICE_DAYS * DAY).sort((a, b) => b.checkedOn.localeCompare(a.checkedOn));
  const here = city?.trim().toLowerCase();
  const own = here ? fresh.find((x) => x.city?.trim().toLowerCase() === here) : undefined;
  return own ?? fresh.find((x) => x.city === null) ?? (here ? null : fresh[0] ?? null);
}
export const priceNote = (x: ShownPrice) => `Price seen, not a quote. ${x.source}, checked on ${x.checkedOn}${x.city ? `, ${x.city}` : ""}.`;

export type ShownProduct = Pick<Product, "id" | "name" | "type" | "brand" | "width" | "depth" | "height" | "sizeSource" | "description" | "variants" | "seller"> & { model: ShownModel | null; price: ShownPrice | null; /** Shown next to it, where the licence asks for it. */ credit: string | null };
/** What the Studio needs to show the model. `version` changes with the files, so a browser may keep them. */
export type ShownModel = { version: string; phoneBytes: number; fullBytes: number; colourPart: string | null };
/** Built field by field, so staff names, notes and where the proof is kept can never leak. */
export function shownProduct(p: Product, city: string | null, today: string): ShownProduct {
  const { id, name, type, brand, width, depth, height, sizeSource, description, variants, seller } = p;
  return { id, name, type, brand, width, depth, height, sizeSource, description, variants, seller, model: shownModel(p.model), price: currentPrice(p, city, today), credit: RIGHTS[p.rights.basis].credit ? `3D model by ${p.rights.author} (CC BY), ${p.rights.sourceUrl}` : null };
}
export const shownModel = (m: ProductModel | null | undefined): ShownModel | null => (m ? { version: `${m.phone.sha256.slice(0, 8)}${m.full.sha256.slice(0, 8)}`, phoneBytes: m.phone.bytes, fullBytes: m.full.bytes, colourPart: m.colourPart } : null);
/** Published, and its permission has not ended. */
export const isShown = (p: Product, today: string) => p.status === "PUBLISHED" && (p.rights.endsOn === null || p.rights.endsOn >= today);

export type ProductSearch = {
  type?: ProductType | null;
  /** The space there is, in mm. */
  maxWidth?: number | null;
  maxDepth?: number | null;
  maxHeight?: number | null;
  /** #RRGGBB: products with a colour near it. */
  colour?: string | null;
  maxPriceInr?: number | null;
  city?: string | null;
  /** Words from the name, brand, description, kind or colours; all must be there. */
  words?: string | null;
};
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
/** How far apart two colours look, 0 the same, about 1 black and white. */
export function colourGap(a: string, b: string): number {
  const [x, y, z] = rgb(a), [u, v, w] = rgb(b);
  return Math.sqrt((2 * (x - u) ** 2 + 4 * (y - v) ** 2 + 3 * (z - w) ** 2) / (9 * 255 ** 2));
}
/** Shades of one colour are within this; grey and blue are not. */
const NEAR = 0.1;

/**
 * Products that fit what was asked, best first: the one that uses the space best, then the cheaper, then by name. With
 * a price limit, a product without a current price is left out, because nobody can say that it is under the limit.
 */
export function searchProducts(all: readonly Product[], q: ProductSearch, today: string): ShownProduct[] {
  const words = (q.words ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 12);
  return all
    .filter((p) => isShown(p, today) && (!q.type || p.type === q.type) && (!q.maxWidth || p.width <= q.maxWidth) && (!q.maxDepth || p.depth <= q.maxDepth) && (!q.maxHeight || p.height <= q.maxHeight)
      && (!q.colour || p.variants.some((v) => colourGap(v.colour, q.colour!) <= NEAR)))
    .filter((p) => { const text = [p.name, p.brand ?? "", p.description, ITEM_TYPES[p.type].name, ...p.variants.map((v) => v.name)].join(" ").toLowerCase(); return words.every((w) => text.includes(w)); })
    .map((p) => shownProduct(p, q.city ?? null, today))
    .filter((p) => !q.maxPriceInr || (p.price !== null && p.price.amountInr <= q.maxPriceInr))
    .sort((a, b) => (q.maxWidth ? b.width - a.width : 0) || (a.price?.amountInr ?? Number.MAX_SAFE_INTEGER) - (b.price?.amountInr ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
