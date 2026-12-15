/**
 * Dynamic pricing (SSOT 140.4 Admin "settings: cities, prices"; 140.5 W3). Products, a price per city, and offers or
 * coupons, changed by an admin without a release. Price points themselves are a Phase 0 business decision (SSOT 138):
 * the defaults in operations.ts are placeholders.
 *
 * A booking keeps the price it was quoted (list price, discount, the offer used), so later changes never alter it.
 */

export const MIN_PRICE_INR = 100;
export const MAX_PRICE_INR = 1_000_000;

export type CityPrice = { city: string; priceInr: number };

export type Product = {
  /** Shown to customers and stored on each booking; unique (case-insensitive). */
  name: string;
  description: string;
  /** Needs an inspector on site (asks for access details at booking); false for a remote review. */
  siteVisit: boolean;
  /** The base price, used where no city price is set. */
  priceInr: number;
  cityPrices: CityPrice[];
  available: boolean;
};

export type OfferKind = "PERCENT" | "FLAT";

export type Offer = {
  id: string;
  /** Shown to customers, e.g. "Launch offer". */
  label: string;
  /** null: an offer that applies by itself. A code: a coupon the customer enters. */
  code: string | null;
  kind: OfferKind;
  /** Percent off (1–90) or rupees off. */
  value: number;
  /** Product names; empty = every product. */
  products: string[];
  /** Cities; empty = every city. */
  cities: string[];
  validFrom: string | null;
  validTo: string | null;
  /** Bookings that may use it (cancelled bookings do not count); null = no limit. */
  maxUses: number | null;
  active: boolean;
};

export type AppliedOffer = { id: string; label: string; code: string | null };

export type Quote = {
  product: string;
  city: string;
  listPriceInr: number;
  discountInr: number;
  priceInr: number;
  offer: AppliedOffer | null;
  /** Why an entered coupon was not applied (the quote is then without it). */
  couponProblem: string | null;
};

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** City names are compared without case or extra spaces ("indore " is Indore). */
export function sameCity(a: string, b: string): boolean {
  return norm(a) === norm(b);
}

export function normaliseCode(code: string): string {
  return code.trim().toUpperCase();
}

export function findProduct(products: Product[], name: string): Product | null {
  return products.find((p) => norm(p.name) === norm(name)) ?? null;
}

/** The city price when one is set, else the base price. */
export function listPrice(product: Product, city: string): number {
  return product.cityPrices.find((c) => sameCity(c.city, city))?.priceInr ?? product.priceInr;
}

/** Why the offer does not apply to this booking, or null when it does. */
export function offerProblem(offer: Offer, product: string, city: string, at: string, uses: number): string | null {
  if (!offer.active) return "This code is not active.";
  if (offer.validFrom && at < offer.validFrom) return "This code is not valid yet.";
  if (offer.validTo && at > offer.validTo) return "This code has expired.";
  if (offer.maxUses !== null && uses >= offer.maxUses) return "This code has been used up.";
  if (offer.products.length > 0 && !offer.products.some((p) => norm(p) === norm(product))) return `This code does not apply to ${product}.`;
  if (offer.cities.length > 0 && !offer.cities.some((c) => sameCity(c, city))) return `This code does not apply in ${city.trim()}.`;
  return null;
}

/** Rupees off, never taking the price below the minimum. */
export function discountFor(offer: Offer, listPriceInr: number): number {
  const raw = offer.kind === "PERCENT" ? Math.round((listPriceInr * offer.value) / 100) : offer.value;
  return Math.max(0, Math.min(raw, listPriceInr - MIN_PRICE_INR));
}

/**
 * The price for one booking. Offers without a code apply by themselves; an entered coupon is tried too; the larger
 * discount wins (they never stack). `uses` counts each offer's bookings so far, by offer id.
 */
export function quote(input: {
  products: Product[];
  offers: Offer[];
  uses: Record<string, number>;
  product: string;
  city: string;
  coupon: string | null;
  at: string;
}): Quote | { problem: string } {
  const product = findProduct(input.products, input.product);
  if (!product || !product.available) return { problem: "This product is not available right now." };
  const list = listPrice(product, input.city);
  const usable = (o: Offer) => offerProblem(o, product.name, input.city, input.at, input.uses[o.id] ?? 0) === null;
  const candidates = input.offers.filter((o) => o.code === null && usable(o));
  let couponProblem: string | null = null;
  const code = input.coupon ? normaliseCode(input.coupon) : "";
  if (code) {
    const coupon = input.offers.find((o) => o.code !== null && o.code === code);
    if (!coupon) couponProblem = "This code is not valid.";
    else {
      couponProblem = offerProblem(coupon, product.name, input.city, input.at, input.uses[coupon.id] ?? 0);
      if (!couponProblem) candidates.push(coupon);
    }
  }
  let best: Offer | null = null;
  let bestDiscount = 0;
  for (const o of candidates) {
    const d = discountFor(o, list);
    // A tie goes to the entered coupon, so the customer sees the code they typed was honoured.
    if (d > bestDiscount || (d === bestDiscount && d > 0 && o.code !== null)) {
      best = o;
      bestDiscount = d;
    }
  }
  if (code && !couponProblem && best?.code !== code) {
    couponProblem = best && bestDiscount > 0 ? "A better offer already applies." : "This code gives no discount on this price.";
  }
  return {
    product: product.name,
    city: input.city.trim(),
    listPriceInr: list,
    discountInr: bestDiscount,
    priceInr: list - bestDiscount,
    offer: best && bestDiscount > 0 ? { id: best.id, label: best.label, code: best.code } : null,
    couponProblem,
  };
}

const whole = (n: number) => Number.isInteger(n);
const priceOk = (n: number) => whole(n) && n >= MIN_PRICE_INR && n <= MAX_PRICE_INR;

/** Checks an admin's catalogue before saving: every problem, in order, as plain sentences. */
export function catalogueProblems(products: Product[], offers: Offer[]): string[] {
  const problems: string[] = [];
  if (products.length === 0) problems.push("Add at least one product.");
  if (products.length > 20) problems.push("At most 20 products.");
  if (products.length > 0 && !products.some((p) => p.available)) problems.push("At least one product must be available.");
  const names = new Set<string>();
  for (const p of products) {
    const name = p.name.trim();
    if (name.length < 2 || name.length > 60) problems.push(`"${name}": the name needs 2–60 characters.`);
    if (names.has(norm(name))) problems.push(`${name}: listed twice.`);
    names.add(norm(name));
    if (!priceOk(p.priceInr)) problems.push(`${name}: price must be a whole number of rupees between ₹100 and ₹10,00,000.`);
    if (p.description.trim().length < 10) problems.push(`${name}: add a description customers understand.`);
    const cities = new Set<string>();
    for (const c of p.cityPrices) {
      if (c.city.trim().length < 2) problems.push(`${name}: a city price has no city.`);
      if (cities.has(norm(c.city))) problems.push(`${name}: ${c.city.trim()} has two prices.`);
      cities.add(norm(c.city));
      if (!priceOk(c.priceInr)) problems.push(`${name} in ${c.city.trim()}: price must be a whole number of rupees between ₹100 and ₹10,00,000.`);
    }
  }
  const ids = new Set<string>();
  const codes = new Set<string>();
  for (const o of offers) {
    const label = o.label.trim() || o.id;
    if (ids.has(o.id)) problems.push(`${label}: the offer id is used twice.`);
    ids.add(o.id);
    if (o.label.trim().length < 3 || o.label.trim().length > 60) problems.push(`${label}: the label needs 3–60 characters.`);
    if (o.code !== null) {
      if (!/^[A-Z0-9]{4,20}$/.test(o.code)) problems.push(`${label}: a code is 4–20 capital letters or digits.`);
      if (codes.has(o.code)) problems.push(`${label}: the code ${o.code} is used twice.`);
      codes.add(o.code);
    }
    if (o.kind === "PERCENT" && (!whole(o.value) || o.value < 1 || o.value > 90)) problems.push(`${label}: percent off must be a whole number from 1 to 90.`);
    if (o.kind === "FLAT" && (!whole(o.value) || o.value < 1 || o.value > MAX_PRICE_INR)) problems.push(`${label}: rupees off must be a whole number of at least ₹1.`);
    if (o.validFrom && o.validTo && o.validTo <= o.validFrom) problems.push(`${label}: the end must be after the start.`);
    if (o.maxUses !== null && (!whole(o.maxUses) || o.maxUses < 1)) problems.push(`${label}: the number of uses must be at least 1.`);
    for (const name of o.products) if (!names.has(norm(name))) problems.push(`${label}: there is no product called ${name}.`);
  }
  return problems;
}
