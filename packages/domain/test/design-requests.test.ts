import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, checkDesign, templateById, type DesignData } from "../src/design.ts";
import { paletteFor, NEUTRAL_PALETTE, readDesignBrief, readDesignRequest, STYLE_PRESETS } from "../src/design-requests.ts";

const plan = (id = "2bhk") => structuredClone(templateById(id)!.data);
/** Runs a request and proves the result can be saved: the patch applies cleanly and passes the checks. */
function run(data: DesignData, text: string, selectedId?: string) {
  const r = readDesignRequest(data, text, { selectedId });
  const next = applyDesignPatch(data, r.ops);
  assert.deepEqual(next.problems, []);
  assert.deepEqual(checkDesign(next.data, { base: data }).errors, []);
  return { ...r, data: next.data, item: (id: string) => next.data.items.find((i) => i.id === id) };
}

test("bigger, smaller and exact sizes", () => {
  assert.equal(run(plan(), "Make the sofa bigger").item("sofa")!.width, 2400);
  assert.equal(run(plan(), "make the sofa smaller").item("sofa")!.width, 2000);
  assert.equal(run(plan(), "make the sofa 1.8 m wide").item("sofa")!.width, 1800);
  assert.equal(run(plan(), "make the sofa bigger by 10 cm").item("sofa")!.width, 2300);
});

test("a size that cannot fit is refused with the reason, and nothing changes", () => {
  const r = run(plan(), "make the sofa 7 m wide");
  assert.deepEqual(r.ops, []);
  assert.match(r.notes[0]!, /does not fit in Living and dining/);
});

test("adds an item in the named room, at a wall, without blocking a door", () => {
  const r = run(plan(), "Add a study desk to bedroom 2");
  const desk = r.item("desk-1")!;
  assert.equal(desk.roomId, "bed2");
  assert.deepEqual(r.notUnderstood, []);
  const door = { x: 3000, w: 900, y: 4600, h: 800 };
  const [w, h] = desk.rotation % 180 === 0 ? [desk.width, desk.depth] : [desk.depth, desk.width];
  assert.ok(!(desk.x < door.x + door.w && door.x < desk.x + w && desk.y < door.y + door.h && door.y < desk.y + h), "clear of the door");
});

test("adding never adds a door-space warning when there is a free spot", () => {
  const before = checkDesign(plan()).warnings.filter((w) => w.code === "front-clearance").length;
  const r = run(plan(), "add a bookshelf in the living room");
  assert.equal(checkDesign(r.data).warnings.filter((w) => w.code === "front-clearance").length, before);
});

test("a wardrobe goes neither in front of a window nor in the way of the next room's door", () => {
  const w = run(plan(), "add a wardrobe in the master bedroom").data.items.at(-1)!;
  const box = w.rotation % 180 === 0 ? { w: w.width, h: w.depth } : { w: w.depth, h: w.width };
  const covers = (x: number, y: number, ww: number, hh: number) => w.x < x + ww && x < w.x + box.w && w.y < y + hh && y < w.y + box.h;
  assert.equal(w.roomId, "master");
  assert.ok(!covers(5200, 7700, 2000, 300), "window");
  assert.ok(!covers(7600, 6900, 800, 750), "door to the master bath");
});

test("asks which one when two items match, and understands the room or the selected item", () => {
  const ask = run(plan(), "remove the wardrobe");
  assert.deepEqual(ask.ops, []);
  assert.match(ask.notes[0]!, /Which wardrobe.*Bedroom 2 or Master bedroom/);
  assert.equal(run(plan(), "remove the wardrobe in the master bedroom").item("mwr"), undefined);
  assert.equal(run(plan(), "remove the wardrobe", "bed2wr").item("bed2wr"), undefined);
  assert.equal(run(plan(), "make it bigger", "sofa").item("sofa")!.width, 2400);
  assert.deepEqual(run(plan(), "make it bigger").notUnderstood, ["make it bigger"]);
});

test("lists, counts and 'both' are all done, never only the first", () => {
  const list = run(plan(), "add a basin and a toilet in the master bath");
  assert.deepEqual(list.data.items.slice(-2).map((i) => [i.type, i.roomId]), [["BASIN", "bath1"], ["TOILET", "bath1"]]);
  const gone = run(plan(), "remove the sofa, the tv unit and the dining table");
  assert.deepEqual(["sofa", "tv", "dining"].map((i) => gone.item(i)), [undefined, undefined, undefined]);
  assert.deepEqual(run(plan(), "add 3 plants in the living room").done, ["Added 3 plants (450 mm wide) in Living and dining."]);
  assert.equal(run(plan(), "add 3 plants in the living room").data.items.filter((i) => i.type === "PLANT").length, 3);
  assert.equal(run(plan(), "add bedside tables in the master bedroom").data.items.filter((i) => i.type === "NIGHTSTAND").length, 2);
  assert.deepEqual(run(plan(), "I need more storage in both bedrooms").data.items.slice(-2).map((i) => i.roomId), ["bed2", "master"]);
});

test("a place next to something else is reported, not silently ignored", () => {
  const r = run(plan(), "Add a desk near the window in bedroom 2");
  assert.equal(r.ops.length, 1);
  assert.deepEqual(r.notUnderstood, ["near the window in bedroom 2"]);
});

test("a colour for one thing does not restyle the whole home", () => {
  for (const t of ["make the sofa white", "a white sofa"]) {
    const r = run(plan(), t);
    assert.equal(r.data.style, null, t);
    assert.equal(r.data.items.find((i) => i.type === "SOFA")!.finish, "white", t);
    assert.deepEqual(r.notUnderstood, [], t);
  }
});

test("white walls are about the walls, not the home's style", () => {
  const r = run(plan(), "change the walls to white");
  assert.equal(r.data.style, null);
  assert.ok(r.data.rooms.every((x) => x.surfaces?.walls?.finishId === "paint" && !x.surfaces.floor));
});

test("a negative is never done", () => {
  for (const t of ["Don't remove the sofa", "do not move the dining table", "never rotate the tv unit", "no walnut"]) {
    const r = run(plan(), t);
    assert.deepEqual(r.ops, [], t);
    assert.equal(r.notUnderstood.length, 1, t);
  }
});

test("several instructions in one message; the parts that fail do not stop the others", () => {
  const r = run(plan(), "Make the sofa bigger, add a plant in the living room and use darker wood. Paint the ceiling with clouds.");
  assert.equal(r.item("sofa")!.width, 2400);
  assert.ok(r.data.items.some((i) => i.type === "PLANT" && i.roomId === "living"));
  assert.equal(r.data.style?.name, "Warm walnut");
  assert.deepEqual(r.notUnderstood, ["Paint the ceiling with clouds"]);
});

test("moves: a distance, another room, another wall, and a wall in the way", () => {
  const p = plan();
  const x = p.items.find((i) => i.id === "sofa")!.x;
  assert.equal(run(p, "move the sofa left 300 mm").item("sofa")!.x, x - 300);
  assert.equal(run(p, "move the dining table to bedroom 2").item("dining")!.roomId, "bed2");
  const wr = run(p, "move the wardrobe in the master bedroom to another wall").item("mwr")!;
  assert.equal(wr.roomId, "master");
  assert.notDeepEqual([wr.x, wr.y], [7300, 4600]);
  assert.match(run(p, "move the sofa left 5 m").notes[0]!, /wall or another item is in the way/);
});

test("turning keeps the item in its room", () => {
  const r = run(plan(), "rotate the dining table");
  assert.equal(r.item("dining")!.rotation, 90);
});

test("a swap is all or nothing", () => {
  const ok = run(plan(), "replace the dining table with an armchair");
  assert.equal(ok.item("dining"), undefined);
  assert.ok(ok.data.items.some((i) => i.type === "ARMCHAIR" && i.roomId === "living"));
  const no = run(plan(), "replace the fridge with a dining table 7 m wide");
  assert.deepEqual(no.ops, []);
  assert.ok(no.item("fridge"));
});

test("bedroom is not a bed, and a room's own name wins over its kind", () => {
  const r = run(plan(), "add a plant in bedroom 2");
  assert.ok(r.data.items.some((i) => i.type === "PLANT" && i.roomId === "bed2"));
  assert.equal(r.data.items.filter((i) => i.type.startsWith("BED_")).length, 2);
});

test("a first brief picks the plan, the style and what to keep, and says what it could not use", () => {
  const b = readDesignBrief("A calm, modern 2BHK in light oak with warm lights. Keep our dining table. About ₹6 lakh.", (id) => plan(id));
  assert.equal(b.templateId, "2bhk");
  assert.equal(b.templateNote, null);
  const d = applyDesignPatch(plan(), b.result.ops).data;
  assert.equal(d.style?.name, "Calm light oak");
  assert.equal(d.items.find((i) => i.id === "dining")!.status, "EXISTING");
  assert.deepEqual(b.result.notUnderstood, ["About ₹6 lakh"]);
  assert.equal(readDesignBrief("1 BHK, white", (id) => plan(id)).templateId, "1bhk");
  assert.match(readDesignBrief("A 3BHK villa", (id) => plan(id)).templateNote!, /not a 3BHK/);
  assert.match(readDesignBrief("Something nice", (id) => plan(id)).templateNote!, /did not say how big/);
  assert.equal(readDesignBrief("Furnish my living room", (id) => plan(id)).templateId, "room");
});

test("the inspector's measurement survives a change made in chat", () => {
  const p = plan();
  for (const r of p.rooms) r.measurement = "INSPECTOR";
  assert.equal(run(p, "make the sofa bigger and add a desk to bedroom 2").ops.length, 2);
});

test("every style has its colours; an unknown style is neutral", () => {
  for (const s of STYLE_PRESETS) assert.equal(paletteFor({ name: s.name, notes: "" }), s.palette);
  assert.equal(paletteFor({ name: "Something else", notes: "" }), NEUTRAL_PALETTE);
  assert.equal(paletteFor(null), NEUTRAL_PALETTE);
});

test("input built to be slow is not", () => {
  const started = performance.now();
  for (const t of ["1" + " ".repeat(50_000) + "x", "add " + "the ".repeat(20_000), "a sofa" + " and".repeat(20_000), ", ".repeat(30_000), "table ".repeat(10_000)]) {
    readDesignBrief(t, () => plan());
    readDesignRequest(plan(), t);
  }
  assert.ok(performance.now() - started < 3000);
  assert.equal(readDesignBrief("a  2   BHK", () => plan()).templateNote, null);
});

test("odd input is safe", () => {
  for (const t of ["", "   ", "...", "🙂", "a".repeat(5000), "add add add", "move", "replace with"]) assert.deepEqual(readDesignRequest(plan(), t).ops, []);
  assert.deepEqual(readDesignRequest(plan("blank"), "add a sofa").ops, []);
});
