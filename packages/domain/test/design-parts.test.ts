import { test } from "node:test";
import assert from "node:assert/strict";
import { costItemProblems, itemsFor, rateForPart, type CostItem } from "../src/cost-library.ts";
import { ITEM_TYPES, templateById, type DesignData, type DesignItem, type ItemType } from "../src/design.ts";
import { designParts, partsCsv, pricedParts, quantityIn } from "../src/design-parts.ts";
import { readDesignRequest } from "../src/design-requests.ts";

/** Made-up test rates: round numbers that are easy to check, not real prices. */
const rate = (o: Partial<CostItem>): CostItem => ({ id: "R", title: "Test rate", system: "Interior", unit: "piece", minPerUnit: 1000, maxPerUnit: 2000, cities: [], assumptions: "a test assumption", exclusions: "delivery", confidence: "LOW", source: "Test data", active: true, updatedAt: "2026-12-01T00:00:00Z", updatedBy: "t", ...o });
const item = (id: string, type: ItemType, o: Partial<DesignItem> = {}): DesignItem => ({ id, roomId: "r", type, name: ITEM_TYPES[type].name, x: 0, y: 0, width: ITEM_TYPES[type].width, depth: ITEM_TYPES[type].depth, height: ITEM_TYPES[type].height, rotation: 0, status: "PROPOSED", finish: null, ...o });
const home = (items: DesignItem[], o: Partial<DesignData> = {}): DesignData => ({ rooms: [{ id: "r", name: "Bedroom", type: "BEDROOM", x: 0, y: 0, width: 4000, depth: 3000, ceilingHeight: 3000, measurement: "INSPECTOR" }], openings: [], items, style: null, ...o });

test("like items are one line; another size, finish or owner is another line", () => {
  const lines = designParts(home([item("a", "CHAIR"), item("b", "CHAIR"), item("c", "CHAIR", { width: 600 }), item("d", "CHAIR", { finish: "oak" }), item("e", "CHAIR", { status: "EXISTING" })])).filter((l) => l.kind !== "SURFACE");
  assert.deepEqual(lines.map((l) => [l.kind, l.quantity]), [["FURNITURE", 2], ["FURNITURE", 1], ["FURNITURE", 1], ["OWNED", 1]]);
});

test("surfaces: floor area, and walls less doors and windows", () => {
  const d = home([], { openings: [{ id: "d", roomId: "r", kind: "DOOR", wall: "N", offset: 0, width: 1000 }, { id: "w", roomId: "r", kind: "WINDOW", wall: "S", offset: 0, width: 1000 }] });
  const by = Object.fromEntries(designParts(d).map((l) => [l.part, l.quantity]));
  assert.equal(by.FLOOR, 129.2); // 12 m²
  assert.equal(by.WALL_PAINT, 416.6); // 14 m × 3 m − 2.1 m² − 1.2 m² = 38.7 m²
  assert.equal(by.TILE_FLOOR, undefined);
  const flat = designParts(templateById("2bhk")!.data).filter((l) => l.kind === "SURFACE");
  assert.deepEqual(flat.map((l) => l.part), ["FLOOR", "TILE_FLOOR", "WALL_PAINT"]);
  assert.ok(!flat[2]!.rooms.includes("Bathroom"));
});

test("a rate can be per piece, per foot of width or per square foot of front", () => {
  const [line] = designParts(home([item("w", "WARDROBE", { width: 1524, height: 2134 })]));
  assert.equal(quantityIn(line!, "piece"), 1);
  assert.equal(quantityIn(line!, "running ft"), 5);
  assert.equal(quantityIn(line!, "sq ft"), 35);
  assert.equal(quantityIn(line!, "job"), null);
  const { lines } = pricedParts(home([item("w", "WARDROBE", { width: 1524, height: 2134 })]), [rate({ design: "WARDROBE", unit: "sq ft" })], null);
  assert.deepEqual(lines[0]!.estimate!.range, { min: 35_000, max: 70_000 });
  assert.match(lines[0]!.estimate!.basis, /^Platform estimate ₹35,000–₹70,000 from .*source: Test data.*Not a quote\./);
});

test("no rate means no price: it is left out of the total, which says what it covers", () => {
  const d = home([item("s", "SOFA"), item("w", "WARDROBE"), item("p", "OTHER", { name: "Pooja unit" }), item("t", "DINING_TABLE", { status: "EXISTING" })]);
  const none = pricedParts(d, [], null);
  assert.deepEqual(none.furniture, { range: null, priced: 0, lines: 3 });
  const some = pricedParts(d, [rate({ design: "SOFA" }), rate({ design: "DINING_TABLE" }), rate({ design: "FLOOR", unit: "sq ft", minPerUnit: 100, maxPerUnit: 200 })], null);
  assert.deepEqual(some.furniture, { range: { min: 1000, max: 2000 }, priced: 1, lines: 3 });
  assert.equal(some.lines.find((l) => l.kind === "OWNED")!.estimate, null, "what they own costs nothing");
  assert.deepEqual(some.surfaces, { range: { min: 12_900, max: 25_900 }, priced: 1, lines: 2 });
  assert.equal(some.approximate, false);
});

test("the city's own rate first, then the most confident, then the newest; never a retired one", () => {
  const all = [rate({ id: "old", design: "SOFA", confidence: "HIGH", updatedAt: "2026-01-01" }), rate({ id: "new", design: "SOFA", confidence: "HIGH" }), rate({ id: "low", design: "SOFA" }), rate({ id: "pune", design: "SOFA", cities: ["Pune"] }), rate({ id: "gone", design: "SOFA", cities: ["Indore"], active: false })];
  assert.equal(rateForPart(all, "SOFA", "pune")!.id, "pune");
  assert.equal(rateForPart(all, "SOFA", "Indore")!.id, "new");
  assert.equal(rateForPart(all, "SOFA", "")!.id, "new");
  assert.equal(rateForPart(all, "WARDROBE", "Pune"), null);
});

test("a design rate needs a unit the parts list can count, and furniture rates stay out of repair estimates", () => {
  assert.deepEqual(costItemProblems(rate({ design: "SOFA" })), []);
  assert.match(costItemProblems(rate({ design: "SOFA", unit: "job" })).join(), /sofa is priced per piece, running ft, sq ft/);
  assert.match(costItemProblems(rate({ design: "FLOOR", unit: "piece" })).join(), /per sq ft/);
  assert.deepEqual(itemsFor([rate({ id: "a", design: "SOFA" }), rate({ id: "b", design: "WALL_PAINT", unit: "sq ft" }), rate({ id: "c" })], "Interior", "").map((i) => i.id).sort(), ["b", "c"]);
});

test("the spreadsheet cannot run a formula from a name, and says it is not a quote", () => {
  const csv = partsCsv(pricedParts(home([item("x", "OTHER", { name: '=HYPERLINK("http://x")' })]), [], null), "Home, first", "2026-12-23");
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`));
  assert.ok(csv.includes('Design,"Home, first"'));
  assert.match(csv, /not quotes/);
  assert.match(csv, /No price yet/);
});

test("asking what it costs points to the list; no figure is ever made up in the chat", () => {
  const d = templateById("2bhk")!.data;
  const r = readDesignRequest(d, "How much will this cost?");
  assert.deepEqual([r.ops.length, r.notUnderstood.length, r.rulesOnly], [0, 0, true]);
  assert.match(r.notes[0]!, /Parts and cost/);
  assert.equal(readDesignRequest(d, "Add a low cost desk to bedroom 2").ops.length, 1);
});
