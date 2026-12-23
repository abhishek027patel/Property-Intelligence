import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, checkDesign, footprint, ITEM_TYPES, templateById, type DesignData, type DesignItem, type DesignOpening, type DesignRoom, type Fit, type ItemType } from "../src/design.ts";
import { designFromInspection } from "../src/design-report.ts";
import { designParts } from "../src/design-parts.ts";
import { fitOf, fitProblem, fitText, KITCHEN_SHAPES, loftHeight, moduleRects, moveModule, refit, wallCabinets, windowsBehind } from "../src/design-modules.ts";
import { readDesignBrief, readDesignRequest, requestNotes } from "../src/design-requests.ts";

const item = (id: string, type: ItemType, o: Partial<DesignItem> = {}): DesignItem => ({ id, roomId: "k", type, name: ITEM_TYPES[type].name, x: 0, y: 0, width: ITEM_TYPES[type].width, depth: ITEM_TYPES[type].depth, height: ITEM_TYPES[type].height, rotation: 0, status: "PROPOSED", finish: null, ...o });
const kitchen = (width: number, depth: number, items: DesignItem[] = [], openings: DesignOpening[] = [], ceilingHeight: number | null = 2900): DesignData => ({ rooms: [{ id: "k", name: "Kitchen", type: "KITCHEN", x: 0, y: 0, width, depth, ceilingHeight, measurement: "MANUAL" }], openings, items, style: null });
const sum = (f: Fit) => f.modules.reduce((s, m) => s + m.width, 0);
const types = (f: Fit | null) => f!.modules.map((m) => m.type);
function say(d: DesignData, text: string, selectedId: string | null = null) {
  const r = readDesignRequest(d, text, { selectedId }), next = applyDesignPatch(d, r.ops);
  assert.deepEqual(next.problems, []);
  assert.deepEqual(checkDesign(next.data, { base: d }).errors, [], text);
  return { data: next.data, done: r.done, notes: requestNotes(r), rulesOnly: r.rulesOnly };
}
const of = (d: DesignData, room: string, type: ItemType) => d.items.find((i) => i.roomId === room && i.type === type)!;

test("modules always add up to the width, whatever the width", () => {
  for (let w = 300; w <= 6000; w += 37) {
    for (const type of ["WARDROBE", "KITCHEN_COUNTER"] as const) {
      const i = item("i", type, { width: w }), d = kitchen(6000, 3000, [i]), fit = fitOf(d, i)!;
      assert.equal(sum(fit), w, `${type} ${w}`);
      assert.equal(fitProblem({ ...i, fit }, d.rooms[0]), null, `${type} ${w}: ${JSON.stringify(fit)}`);
      for (const to of [w - 13, w + 777, 450]) if (to >= 300) { const again = refit(fit, type, to); assert.equal(sum(again), to); assert.equal(fitProblem({ ...i, width: to, fit: again }, d.rooms[0]), null, `${type} ${w} → ${to}`); }
    }
  }
});

test("a kitchen run: sink under the window, hob away from it and from the fridge", () => {
  const win: DesignOpening = { id: "w", roomId: "k", kind: "WINDOW", wall: "N", offset: 400, width: 1000 };
  const c = item("c", "KITCHEN_COUNTER", { width: 3000 }), d = kitchen(4000, 3000, [c], [win]);
  assert.deepEqual(windowsBehind(d, c), [{ from: 400, to: 1400 }]);
  const fit = fitOf(d, c)!;
  let x = 0;
  const at = Object.fromEntries(fit.modules.map((m) => { x += m.width; return [m.type, x - m.width]; }));
  assert.ok(Math.abs(at.SINK! + 300 - 900) <= 150, JSON.stringify(fit));
  assert.ok(at.HOB! >= 1400 && at.HOB! + 600 <= 2700, "not under the window, not at the very end");
  assert.ok(at.HOB! - at.SINK! - 600 >= 600, "worktop between them");
  const next = types(fit)[types(fit).indexOf("HOB") + 1], before = types(fit)[types(fit).indexOf("HOB") - 1];
  assert.ok([next, before].includes("DRAWERS"));
});

test("left and right are as you stand in front, on every wall", () => {
  const win = (wall: "N" | "E" | "S" | "W"): DesignOpening => ({ id: "w", roomId: "k", kind: "WINDOW", wall, offset: 0, width: 800 });
  const places = [[0, 0, "N", 0], [90, 3400, "E", 0], [180, 0, "S", 0], [270, 0, "W", 0]] as const;
  for (const [rotation, x, wall] of places) {
    const c = item("c", "KITCHEN_COUNTER", { width: 3000, rotation, x, y: rotation === 180 ? 3400 : 0 });
    const d = kitchen(4000, 4000, [c], [win(wall)]);
    // A window at the start of the wall is at the item's left on N and E, at its right on S and W.
    assert.deepEqual(windowsBehind(d, c), rotation === 0 || rotation === 90 ? [{ from: 0, to: 800 }] : [{ from: 2200, to: 3000 }], wall);
    const rects = moduleRects(d, c), f = footprint(c), sink = rects.find((r) => r.type === "SINK")!;
    assert.equal(rects.reduce((s, r) => s + r.w * r.h, 0), f.w * f.h, "they fill the counter");
    assert.ok((wall === "N" || wall === "S" ? sink.x : sink.y) < 800, `the sink is by the window on ${wall}`);
  }
});

test("one sink and one hob in a kitchen, shared over its runs; none on what the customer owns", () => {
  const d = kitchen(4000, 4000, [item("a", "KITCHEN_COUNTER", { width: 3000 }), item("b", "KITCHEN_COUNTER", { width: 2000, y: 3400, rotation: 180 })]);
  const all = d.items.flatMap((i) => types(fitOf(d, i)));
  assert.equal(all.filter((t) => t === "SINK").length, 1);
  assert.equal(all.filter((t) => t === "HOB").length, 1);
  assert.equal(fitOf(d, item("o", "WARDROBE", { status: "EXISTING" })), null);
  assert.equal(fitOf(d, item("s", "SOFA")), null);
});

test("every kitchen shape fits a big kitchen, with room to walk and the doorway clear", () => {
  const door: DesignOpening = { id: "d", roomId: "k", kind: "DOOR", wall: "S", offset: 1600, width: 900 };
  const start = kitchen(4200, 4000, [item("c", "KITCHEN_COUNTER"), item("f", "FRIDGE", { x: 3500, y: 0 })], [door]);
  const said = { STRAIGHT: "Make the kitchen straight", L: "I want an L-shaped kitchen", U: "Make the kitchen U-shaped", PARALLEL: "Make it a parallel kitchen", ISLAND: "Add an island to the kitchen" };
  for (const shape of KITCHEN_SHAPES) {
    const r = say(start, said[shape]), runs = r.data.items.filter((i) => i.type === "KITCHEN_COUNTER");
    assert.equal(r.notes, "", shape);
    assert.equal(r.rulesOnly, true);
    assert.equal(runs.length, { STRAIGHT: 1, L: 2, U: 3, PARALLEL: 2, ISLAND: 2 }[shape], shape);
    assert.ok(r.data.items.some((i) => i.type === "FRIDGE"), "the fridge keeps a place");
    assert.ok(!checkDesign(r.data).warnings.some((w) => w.code === "front-clearance"), `${shape}: room in front`);
    for (const i of r.data.items) { const f = footprint(i); assert.ok(!(f.x < 2500 && f.x + f.w > 1600 && f.y + f.h > 3200), `${shape}: ${i.name} is clear of the door`); }
    const turned = new Set(runs.map((i) => i.rotation % 180));
    if (shape === "L" || shape === "U") assert.equal(turned.size, 2);
    if (shape === "PARALLEL") assert.ok(turned.size === 1 && runs[0]!.rotation !== runs[1]!.rotation);
    if (shape === "ISLAND") assert.ok(runs.some((i) => i.name === "Kitchen island" && !types(fitOf(r.data, i)).includes("HOB")));
  }
});

test("asking for the same shape changes nothing; another shape keeps the wall cabinets", () => {
  const l = say(kitchen(4200, 4000, [item("c", "KITCHEN_COUNTER")]), "Make the kitchen L-shaped");
  const up = say(l.data, "Add wall cabinets to the kitchen");
  assert.equal(up.done.length, 1, "said once for both counters");
  assert.match(say(up.data, "Make the kitchen L-shaped").notes, /already has an L-shaped kitchen/);
  const u = say(up.data, "Make the kitchen U-shaped");
  assert.ok(u.data.items.filter((i) => i.type === "KITCHEN_COUNTER").every((i) => i.fit?.above), u.done.join());
});

test("a shape that does not fit is refused, and nothing is touched", () => {
  const small = kitchen(1900, 2000, [item("c", "KITCHEN_COUNTER", { width: 1500 })]);
  for (const t of ["Make the kitchen U-shaped", "Add an island to the kitchen"]) {
    const r = say(small, t);
    assert.deepEqual(r.data, small);
    assert.match(r.notes, /There is no space for .* in Kitchen \(1,900 mm × 2,000 mm\)/);
  }
  const own = kitchen(4200, 4000, [item("c", "KITCHEN_COUNTER", { status: "EXISTING" })]);
  assert.match(say(own, "Make the kitchen L-shaped").notes, /is yours/);
  assert.match(say({ ...small, rooms: [{ ...small.rooms[0]!, type: "BEDROOM", name: "Bedroom" }], items: [] }, "I want an L-shaped kitchen").notes, /no kitchen in this design/);
});

test("measured homes and briefs can have a kitchen shape", () => {
  const home = designFromInspection([["Living room", "5.6", "4.2"], ["Kitchen", "3.4", "3.0"]].map(([room, lengthM, widthM]) => ({ id: room!, room: room!, lengthM: lengthM!, widthM: widthM!, heightM: "2.9" })))!;
  const r = say(home, "Make the kitchen L-shaped");
  assert.equal(r.data.items.filter((i) => i.type === "KITCHEN_COUNTER").length, 2);
  const b = readDesignBrief("A calm 2BHK in light oak with an L-shaped kitchen", (t) => templateById(t)!.data);
  assert.ok(b.result.done.some((x) => /L-shaped kitchen/.test(x)), b.result.done.join());
});

test("wardrobes: doors, loft, drawers, finish", () => {
  const d = templateById("2bhk")!.data;
  let r = say(d, "Make the wardrobe in bedroom 2 sliding");
  assert.equal(of(r.data, "bed2", "WARDROBE").fit!.front, "SLIDING");
  assert.match(say(r.data, "Make the wardrobe in bedroom 2 sliding").notes, /already has sliding doors/);
  assert.match(say(d, "Give the wardrobe in the master bedroom sliding doors").notes, /at least 1,200 mm wide/);
  r = say(d, "Add a loft to both wardrobes");
  assert.equal(r.data.items.length, d.items.length, "a loft is not another wardrobe");
  assert.equal(r.data.items.filter((i) => i.fit?.above).length, 2);
  assert.equal(say(r.data, "Remove the loft from the wardrobe in bedroom 2").data.items.filter((i) => i.fit?.above).length, 1);
  r = say(d, "Add drawers to the wardrobe in the master bedroom");
  assert.ok(types(of(r.data, "master", "WARDROBE").fit!).includes("INNER_DRAWERS"));
  r = say(d, "Make the wardrobe in bedroom 2 white matte");
  assert.equal(of(r.data, "bed2", "WARDROBE").finish, "white matte");
  r = say(d, "Add a wardrobe with sliding doors to the living room");
  assert.equal(of(r.data, "living", "WARDROBE").fit!.front, "SLIDING");
});

test("a clicked wardrobe is what “it” and “the doors” mean", () => {
  const d = templateById("2bhk")!.data, id = of(d, "bed2", "WARDROBE").id;
  for (const t of ["Make it sliding", "Make the doors sliding"]) assert.equal(say(d, t, id).data.items.find((i) => i.id === id)!.fit?.front, "SLIDING", t);
  assert.ok(say(d, "Add a loft", id).data.items.find((i) => i.id === id)!.fit!.above);
});

test("lofts need space under the measured ceiling", () => {
  const room = { ceilingHeight: 2400 }, w = item("w", "WARDROBE");
  assert.equal(loftHeight(w, room), 0);
  assert.equal(loftHeight(w, { ceilingHeight: 2550 }), 450);
  assert.equal(loftHeight(w, { ceilingHeight: 2900 }), 600);
  assert.equal(loftHeight(w, { ceilingHeight: null }), 600);
  assert.match(say(kitchen(4000, 3000, [w], [], 2400), "Add a loft to the wardrobe").notes, /no space for a loft.*2400 mm high/);
});

test("sink and hob: move, swap, under the window; wall cabinets skip the window and the hob", () => {
  const d = templateById("2bhk")!.data, c = of(d, "kitchen", "KITCHEN_COUNTER");
  let r = say(d, "Move the sink to the right");
  assert.equal(types(fitOf(r.data, of(r.data, "kitchen", "KITCHEN_COUNTER"))).at(-1), "SINK");
  r = say(d, "Swap the sink and the hob");
  const was = types(fitOf(d, c)), now = types(fitOf(r.data, of(r.data, "kitchen", "KITCHEN_COUNTER")));
  assert.equal(now.indexOf("SINK"), was.indexOf("HOB"));
  r = say(d, "Add wall cabinets to the kitchen");
  const i = of(r.data, "kitchen", "KITCHEN_COUNTER"), fit = fitOf(r.data, i)!, windows = windowsBehind(r.data, i);
  for (const w of wallCabinets(r.data, i, fit)) for (const x of windows) assert.ok(w.to <= x.from || w.from >= x.to);
  assert.equal(say(d, "Add a wash basin to the bathroom and move it to the left").data.items.some((x) => x.fit), false, "a bathroom basin is not the kitchen sink");
  assert.equal(moveModule({ modules: [{ type: "CUPBOARD", width: 600 }], front: "HINGED", above: false }, "SINK", "left"), null);
});

test("changing the width keeps the choices inside", () => {
  const d = say(templateById("2bhk")!.data, "Make the wardrobe in bedroom 2 sliding").data, id = of(d, "bed2", "WARDROBE").id;
  const wide = applyDesignPatch(d, [{ op: "updateItem", id, set: { width: 1250 } }]).data;
  assert.equal(wide.items.find((i) => i.id === id)!.fit!.front, "SLIDING");
  assert.equal(sum(wide.items.find((i) => i.id === id)!.fit!), 1250);
  const narrow = applyDesignPatch(d, [{ op: "updateItem", id, set: { width: 900 } }]).data;
  assert.equal(narrow.items.find((i) => i.id === id)!.fit!.front, "HINGED", "too narrow to slide");
  assert.deepEqual(checkDesign(narrow, { base: d }).errors, []);
});

test("a broken inside is refused", () => {
  const w = item("w", "WARDROBE"), room: DesignRoom = kitchen(4000, 3000).rooms[0]!;
  const bad = (fit: Fit, o: Partial<DesignItem> = {}) => checkDesign(kitchen(4000, 3000, [{ ...w, ...o, fit }])).errors.map((e) => e.code);
  assert.deepEqual(bad({ modules: [{ type: "HANGING", width: 1000 }], front: "HINGED", above: false }), ["fit"]);
  assert.deepEqual(bad({ modules: [{ type: "HOB", width: 1200 }], front: "HINGED", above: false }), ["fit"]);
  assert.deepEqual(bad({ modules: [{ type: "HANGING", width: 1200 }], front: "HINGED", above: false }, { status: "EXISTING" }), ["fit"]);
  assert.equal(fitProblem({ ...w, fit: { modules: [{ type: "HANGING", width: 1200 }], front: "HINGED", above: false } }, room), null);
});

test("makers and the parts list get the inside in words; different insides are different lines", () => {
  const d = templateById("2bhk")!.data;
  assert.match(fitText(d, of(d, "bed2", "WARDROBE"))!, /^2 bays, left to right: hanging space 650 mm, shelves 650 mm\. Hinged doors\.$/);
  assert.match(fitText(d, of(d, "kitchen", "KITCHEN_COUNTER"))!, /Confirm water, drain and gas points on site\./);
  const line = designParts(d).find((l) => l.part === "KITCHEN_COUNTER")!;
  assert.match(line.note!, /sink 600 mm/);
  const two = kitchen(6000, 3000, [item("a", "WARDROBE"), item("b", "WARDROBE", { x: 2000 })]);
  assert.equal(designParts(two).filter((l) => l.part === "WARDROBE").length, 1);
  assert.equal(designParts(say(two, "Add a loft", "a").data).filter((l) => l.part === "WARDROBE").length, 2);
});

test("other furniture is not mistaken for a kitchen or a wardrobe", () => {
  const d = templateById("2bhk")!.data;
  for (const t of ["Add an L-shaped sofa to the living room", "Add shelves to the living room", "Add a chest of drawers to bedroom 2", "A white kitchen"]) {
    const r = readDesignRequest(d, t);
    assert.equal(r.rulesOnly, false, t);
    assert.ok(!r.done.some((x) => /kitchen in|drawers, instead/.test(x)), t);
  }
});
