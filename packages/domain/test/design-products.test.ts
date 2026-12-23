import { test } from "node:test";
import assert from "node:assert/strict";
import type { ShownProduct } from "../src/catalog.ts";
import { pricedParts } from "../src/design-parts.ts";
import { linesForTrade } from "../src/design-quotes.ts";
import { chooseProduct, productOffers, readProductAsk, type ProductAsk } from "../src/design-products.ts";
import { itemTypesIn, readDesignRequest, tvSize } from "../src/design-requests.ts";
import { applyDesignPatch, checkDesign, hangingHeight, ITEM_TYPES, templateById, type DesignData } from "../src/design.ts";

type Changed = Extract<ReturnType<typeof chooseProduct>, { ops: unknown }>;
const home = () => structuredClone(templateById("2bhk")!.data);
/** Synthetic products, for tests only. */
const made = (id: string, type: keyof typeof ITEM_TYPES, width: number, depth: number, height: number, set: Partial<ShownProduct> = {}) => ({ id, type, name: `Test ${id}`, brand: null, width, depth, height, sizeSource: "", description: "", variants: [{ id: "a", name: "Grey", colour: "#8A8D91" }, { id: "b", name: "Blue", colour: "#3355AA" }], seller: null, model: null, price: null, credit: null, ...set }) as ShownProduct;
const ask = (text: string, data = home(), selectedId: string | null = null) => readProductAsk(data, text, { selectedId });
const find = (text: string, data?: DesignData, selectedId?: string) => { const a = ask(text, data, selectedId); assert.ok(a && "searches" in a, `${text}: ${JSON.stringify(a)}`); return a as ProductAsk; };

test("what is looked for: kind, price, width, colour, city and the item to replace", () => {
  assert.deepEqual(find("Show me real sofas"), { searches: [{ type: "SOFA" }], minWidth: null, itemId: "sofa", roomId: null, name: "sofa" });
  const money = (t: string) => find(t).searches[0]!.maxPriceInr;
  assert.deepEqual([money("find a sofa under ₹50,000"), money("show sofas below 45k"), money("sofa options under 1.5 lakh"), money("which sofas are within Rs. 60000")], [50_000, 45_000, 150_000, 60_000]);
  const wide = find("show me grey sofas under 2.2 m and under 80,000");
  assert.deepEqual([wide.searches[0]!.maxWidth, wide.searches[0]!.maxPriceInr, typeof wide.searches[0]!.colour], [2200, 80_000, "string"]);
  assert.equal(find("show me sofas in Indore").searches[0]!.city, "Indore");
  assert.equal(find("show me sofas in Living and dining").searches[0]!.city, undefined);
  assert.equal(find("show me real options for this", undefined, "dining").itemId, "dining");
  const tv = find("show me 55 inch TVs");
  assert.deepEqual([tv.itemId, tv.minWidth! < 1230 && tv.searches[0]!.maxWidth! > 1230, tv.searches[0]!.maxPriceInr], [null, true, undefined]);
  assert.equal(find("find a new sofa for the living room").itemId, null, "one more, not instead");
});

test("other messages are left to the design rules", () => {
  for (const t of ["Make the sofa bigger", "Add a sofa", "Show it at night", "show me the kitchen in 3D", "Which lights suit the bedroom", "remove the sofa", "How much does it cost", "White marble floor in the living room"]) assert.equal(ask(t), null, t);
  assert.ok("question" in ask("show me furniture products")!);
});

test("choosing replaces the item against the same wall; a colour is chosen with it", () => {
  const data = home(), was = data.items.find((i) => i.id === "sofa")!, c = chooseProduct(data, made("PRD-00000001", "SOFA", 1900, 850, 780), "b", { itemId: "sofa", roomId: null });
  assert.ok("ops" in c);
  const next = applyDesignPatch(data, c.ops), now = next.data.items.find((i) => i.id === "sofa")!;
  assert.deepEqual([now.name, now.width, now.depth, now.height, now.finish, now.product], ["Test PRD-00000001", 1900, 850, 780, "Blue", { id: "PRD-00000001", variantId: "b" }]);
  assert.equal(now.rotation, was.rotation);
  assert.match(c.done, /replaces sofa in Living/);
  assert.deepEqual(checkDesign(next.data, { base: data }).errors, []);
  assert.equal(next.data.items.length, data.items.length);
  assert.match((chooseProduct(next.data, made("PRD-00000001", "SOFA", 1900, 850, 780), "a", { itemId: "sofa", roomId: null }) as { done: string }).done, /is now grey/);
});

test("only products that fit are offered, in the catalogue's own order", () => {
  const data = home(), a = find("show me sofas", data), { offers, tooBig } = productOffers(data, a, [made("PRD-0000000A", "SOFA", 2000, 900, 800), made("PRD-0000000B", "SOFA", 7900, 900, 800), made("PRD-0000000C", "SOFA", 1800, 900, 800)], (p) => p.variants[0]!.id);
  assert.deepEqual([offers.map((o) => o.product.id), tooBig], [["PRD-0000000A", "PRD-0000000C"], 1]);
  assert.ok("problem" in chooseProduct(data, made("PRD-0000000B", "SOFA", 7900, 900, 800), "a", { itemId: "sofa", roomId: null }));
});

test("changing a product's size makes it a plain item again, and says so", () => {
  const data = home(), c = chooseProduct(data, made("PRD-00000001", "SOFA", 1900, 850, 780), "a", { itemId: "sofa", roomId: null }) as Changed, now = applyDesignPatch(data, c.ops).data;
  const r = readDesignRequest(now, "make the sofa bigger"), next = applyDesignPatch(now, r.ops).data.items.find((i) => i.id === "sofa")!;
  assert.deepEqual([next.product, next.name], [undefined, "Sofa"]);
  assert.match(r.notes.join(), /not that product/);
});

test("parts: the price someone was told, times the count; makers are not asked to quote on it", () => {
  const data = home(), price = { amountInr: 42_000, city: "Indore", source: "Told by a test shop", checkedOn: "2026-12-20" }, p = made("PRD-00000001", "SOFA", 1900, 850, 780, { price, seller: { name: "Test shop", url: null } });
  const now = applyDesignPatch(data, (chooseProduct(data, p, "a", { itemId: "sofa", roomId: null }) as Changed).ops).data, list = pricedParts(now, [], null, [p]), line = list.lines.find((l) => l.product)!;
  assert.deepEqual([line.seen?.amountInr, line.estimate, list.furniture.range], [42_000, null, { min: 42_000, max: 42_000 }]);
  assert.equal(pricedParts(now, [], null, []).lines.find((l) => l.product)!.seen, null, "no longer offered: no price");
  assert.ok(!linesForTrade(list.lines, "Interior works").some((l) => l.product));
});

test("a TV hangs above its unit, clear of doors and tall furniture; its size comes from the inches", () => {
  assert.deepEqual([itemTypesIn("a TV"), itemTypesIn("the TV unit")], [["TV"], ["TV_UNIT"]]);
  const s = tvSize('a 55" TV')!;
  assert.ok(Math.abs(s.width - 1230) < 15 && Math.abs(s.height - 710) < 15);
  assert.equal(tvSize("a TV"), null);
  const data = home(), r = readDesignRequest(data, "Add a 55 inch TV in the living room"), next = applyDesignPatch(data, r.ops).data, tv = next.items.find((i) => i.type === "TV")!, unit = next.items.find((i) => i.id === "tv")!;
  assert.deepEqual([tv.width, tv.rotation, tv.y], [1230, unit.rotation, unit.y]);
  assert.ok(Math.abs(tv.x + tv.width / 2 - unit.x - unit.width / 2) <= 1, "centred over the unit");
  assert.ok(hangingHeight(next, tv) >= unit.height + 100);
  assert.deepEqual(checkDesign(next, { base: data }).errors, []);
  const behind = { ...next, items: next.items.map((i) => (i.id === "tv" ? { ...i, height: 1800 } : i)) };
  assert.ok(checkDesign(behind, { base: data }).errors.some((e) => /TV overlaps/.test(e.message)));
  // Without a TV, "the TV" still means the unit people already have.
  assert.equal(readDesignRequest(data, "remove the TV").ops[0]!.op, "removeItem");
  const bigger = readDesignRequest(next, "make the TV 65 inch");
  assert.equal(applyDesignPatch(next, bigger.ops).data.items.find((i) => i.type === "TV")!.width, 1450);
});
