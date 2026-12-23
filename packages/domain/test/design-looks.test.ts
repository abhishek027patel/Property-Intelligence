import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, checkDesign, footprint, SURFACE_PARTS, templateById, type DesignData, type LightPoint } from "../src/design.ts";
import { FIXTURES, LIGHT_NOTE, lightSpots, lightsIn, timeIn } from "../src/design-lights.ts";
import { colourName, FINISH_IDS, FINISHES, finishText, fullFinish, surfaceOf } from "../src/design-surfaces.ts";
import { readDesignBrief, readDesignRequest } from "../src/design-requests.ts";
import { designParts, pricedParts } from "../src/design-parts.ts";
import { linesForTrade } from "../src/design-quotes.ts";
import { readDesignChange } from "../src/ai-design-change.ts";
import type { CostItem } from "../src/cost-library.ts";

const plan = () => structuredClone(templateById("2bhk")!.data);
function say(data: DesignData, ...texts: string[]) {
  let d = data, notes: string[] = [], done: string[] = [], missed: string[] = [];
  for (const t of texts) {
    const r = readDesignRequest(d, t), next = applyDesignPatch(d, r.ops);
    assert.deepEqual([next.problems, checkDesign(next.data, { base: d }).errors], [[], []], t);
    [d, notes, done, missed] = [next.data, r.notes, r.done, r.notUnderstood];
  }
  return { d, notes, done, missed, surface: (room: string, part: "floor" | "walls") => { const f = d.rooms.find((r) => r.id === room)!.surfaces?.[part]; return f ? finishText(f) : null; }, lights: (id: string) => lightsIn(d, { id }) };
}

test("floors and walls by chat: kind, colours, size, shine, grout, one room or several", () => {
  assert.equal(say(plan(), "White marble floor in the kitchen").surface("kitchen", "floor"), "White marble, 800 mm");
  assert.equal(say(plan(), "polished black marble 1200 x 1200 floor in the living room").surface("living", "floor"), "Black marble, 1,200 mm, polished");
  assert.equal(say(plan(), "2x2 feet grey tiles in the kitchen").surface("kitchen", "floor"), "Grey square tiles, 610 mm");
  assert.equal(say(plan(), "blue and white patterned tiles on the master bath floor").surface("bath1", "floor"), "Blue and white patterned cement tiles, 200 mm");
  const metro = say(plan(), "White metro tiles with black grout on the walls of the bathroom next to the kitchen");
  assert.deepEqual(metro.d.rooms.find((r) => r.id === "bath2")!.surfaces?.walls?.colours, ["#F2F1ED", "#F2F1ED", "#26272A"]);
  const green = say(plan(), "Paint the bedrooms sage green");
  assert.deepEqual(["bed2", "master", "living"].map((r) => green.surface(r, "walls")), ["Sage green paint", "Sage green paint", null]);
  const both = say(plan(), "white walls and a walnut floor in bedroom 2");
  assert.deepEqual([both.surface("bed2", "walls"), both.surface("bed2", "floor"), both.surface("master", "floor")], ["White paint", "Walnut planks", null]);
});

test("wood without a room goes to the dry rooms; a colour alone keeps the kind of floor", () => {
  const s = say(plan(), "walnut floor");
  assert.deepEqual(s.d.rooms.filter((r) => r.surfaces?.floor).map((r) => r.id).sort(), ["bed2", "living", "master", "passage"]);
  assert.equal(say(plan(), "hexagon tiles in the kitchen", "make the kitchen floor green").d.rooms.find((r) => r.id === "kitchen")!.surfaces!.floor!.finishId, "tile-hexagon");
  assert.equal(say(plan(), "white marble floor in the kitchen", "remove the marble floor in the kitchen").surface("kitchen", "floor"), null);
});

test("what cannot be done is said, never done halfway: one wall, a backsplash, a ceiling, paint on a floor", () => {
  for (const t of ["Paint the left wall of the living room green", "a green accent wall in the living room", "marble backsplash in the kitchen"]) {
    const s = say(plan(), t);
    assert.deepEqual([s.done, s.notes.length], [[], 1], t);
  }
  assert.deepEqual(say(plan(), "Paint the ceiling white").done, []);
  const wrong = applyDesignPatch(plan(), [{ op: "setSurface", roomId: "living", part: "floor", finish: { finishId: "paint" } }]).data;
  assert.match(checkDesign(wrong).errors[0]!.message, /paint is for walls/);
  for (const finish of [{ finishId: "gold-leaf" }, { finishId: "marble", colours: ["red"] }, { finishId: "marble", sizeMm: 0 }, { finishId: "marble", shine: 4 }]) assert.equal(checkDesign(applyDesignPatch(plan(), [{ op: "setSurface", roomId: "living", part: "floor", finish }]).data).errors.length, 1);
});

test("words that only mention a wall, a floor or something light do not change finishes or lights", () => {
  for (const t of ["add wall cabinets to the kitchen", "move the sofa to the left wall", "add a rug on the floor in bedroom 2", "light oak", "add a light grey sofa in bedroom 2", "add a window on the bottom wall of the living room"]) {
    const { d } = say(plan(), t);
    assert.ok(!d.lights && d.rooms.every((r) => !r.surfaces), t);
  }
});

test("lights by chat: kinds, counts, places, warmth, brightness", () => {
  const p = say(plan(), "add two pendants over the dining table"), t = footprint(p.d.items.find((i) => i.id === "dining")!);
  assert.equal(p.lights("living").length, 2);
  for (const l of p.lights("living")) assert.ok(l.fixture === "PENDANT" && l.x > t.x && l.x < t.x + t.w && l.y > t.y && l.y < t.y + t.h && l.heightMm > 1400);
  const w = say(plan(), "warm lights in the master bedroom");
  assert.ok(w.lights("master").length >= 4 && w.lights("master").every((l) => l.fixture === "DOWNLIGHT" && l.kelvin === 2700) && !w.lights("bed2").length);
  assert.equal(say(plan(), "4000K lights in the kitchen").lights("kitchen")[0]!.kelvin, 4000);
  assert.equal(say(plan(), "add 6 downlights in the living room", "add 4 downlights in the living room").lights("living").length, 4, "laid out again, not doubled");
  const dim = say(plan(), "add cove lighting in the living room", "add a floor lamp by the sofa", "make the lights in the living room dimmer");
  assert.deepEqual(dim.lights("living").map((l) => [l.fixture, l.brightness]), [["STRIP", 0.4], ["FLOOR_LAMP", 0.4]]);
  assert.equal(say(dim.d, "remove the floor lamp").lights("living").length, 1);
  assert.equal(say(plan(), "warm lights in every room").done.length, 2, "said once, not once a room");
  assert.match(say(plan(), "make the pendant lights warmer").notes[0]!, /no pendant lights/);
});

test("a floor lamp stands on free floor, clear of furniture and doors; wall lights keep off windows", () => {
  const { d } = say(plan(), "add a floor lamp in every room", "add wall lights in every room");
  for (const l of d.lights!.filter((x) => x.fixture === "FLOOR_LAMP")) for (const i of d.items.filter((x) => x.roomId === l.roomId && x.type !== "RUG")) { const f = footprint(i); assert.ok(l.x + 174 <= f.x || l.x - 174 >= f.x + f.w || l.y + 174 <= f.y || l.y - 174 >= f.y + f.h, `${l.id} in ${i.name}`); }
  assert.ok(d.lights!.some((l) => l.fixture === "WALL"));
  for (const r of d.rooms) for (const s of lightSpots(d, r, { fixture: "DOWNLIGHT", count: 7 })) assert.ok(s.x > r.x && s.x < r.x + r.width && s.y > r.y && s.y < r.y + r.depth);
});

test("every design with lights says it is not an electrical plan", () => {
  const { d, done } = say(plan(), "warm lights in the kitchen");
  assert.ok(checkDesign(d).warnings.some((w) => w.message === LIGHT_NOTE));
  assert.match(done.at(-1)!, /electrician plans the wiring/);
  assert.ok(!checkDesign(plan()).warnings.some((w) => w.code === "lights"));
});

test("lights move, turn and go with their room", () => {
  const { d } = say(plan(), "add a floor lamp in bedroom 2"), l = d.lights![0]!, r = d.rooms.find((x) => x.id === "bed2")!;
  const moved = applyDesignPatch(d, [{ op: "moveRoom", id: "bed2", x: r.x - 5000, y: r.y + 900 }]).data.lights![0]!;
  assert.deepEqual([moved.x, moved.y], [l.x - 5000, l.y + 900]);
  let t = d;
  for (let i = 0; i < 4; i++) { t = applyDesignPatch(t, [{ op: "turnRoom", id: "bed2" }]).data; const x = t.lights![0]!, q = t.rooms.find((y) => y.id === "bed2")!; assert.ok(x.x >= q.x && x.x <= q.x + q.width && x.y >= q.y && x.y <= q.y + q.depth); }
  assert.deepEqual(t.lights, d.lights, "four quarter turns bring it back");
  assert.equal(applyDesignPatch(d, [{ op: "removeRoom", id: "bed2" }]).data.lights, undefined);
  const bad = (set: Partial<LightPoint>) => checkDesign({ ...d, lights: [{ ...l, ...set }] }).errors.length;
  assert.deepEqual([bad({}), bad({ x: -9999 }), bad({ heightMm: 5000 }), bad({ kelvin: 100 }), bad({ brightness: 3 }), bad({ roomId: "none" })], [0, 1, 1, 1, 1, 1]);
});

test("a first message with a style, lights and walls gets all three", () => {
  const b = readDesignBrief("A calm 2BHK in light oak with warm lights and white walls.", () => plan()), d = applyDesignPatch(plan(), b.result.ops).data;
  assert.equal(d.style?.name, "Calm light oak");
  assert.ok(d.lights!.length > 10 && d.rooms.every((r) => r.surfaces?.walls));
  assert.deepEqual(b.result.notUnderstood, []);
});

test("the parts list measures each finish, and prices only what a rate is really for", () => {
  const { d } = say(plan(), "white marble floor in the kitchen", "hexagon tiles in the bathroom next to the kitchen", "walnut floor in bedroom 2", "sage green walls in bedroom 2", "add 4 downlights in the kitchen");
  const parts = designParts(d), by = (n: string, f?: RegExp) => parts.find((p) => p.name === n && (!f || f.test(p.finish ?? "")))!, m2 = (id: string) => { const r = d.rooms.find((x) => x.id === id)!; return (r.width * r.depth) / 1e6; };
  assert.equal(by("Floor stone").quantity, Math.round(m2("kitchen") * 107.639) / 10, "kitchen floor area");
  assert.equal(by("Floor tiles", /hexagon/).quantity, Math.round(m2("bath2") * 107.639) / 10, "bathroom floor area");
  // Every floor is counted once, chosen or not.
  const floors = parts.filter((p) => p.kind === "SURFACE" && (p.id.startsWith("surface-floor") || p.id === "surface-tile_floor")).reduce((s, p) => s + p.quantity, 0);
  assert.ok(Math.abs(floors - d.rooms.reduce((s, r) => s + m2(r.id), 0) * 10.7639) < 0.5);
  assert.deepEqual([by("Floor stone").part, by("Floor wood").part, by("Wall paint", /Sage/).part, by("Downlight").part], [null, "FLOOR", "WALL_PAINT", null]);
  const rate: CostItem = { id: "c", work: "x", trade: "t", city: "Pune", unit: "sq ft", min: 100, max: 200, source: "test", updatedAt: "2026-12-01", assumptions: "", exclusions: "", design: "TILE_FLOOR" } as unknown as CostItem;
  const priced = pricedParts(d, [rate], "Pune").lines;
  assert.equal(priced.find((l) => l.name === "Floor stone")!.estimate, null, "no tile price for marble");
  assert.deepEqual(linesForTrade(priced, "Electrical").map((l) => l.kind), ["LIGHT"]);
  assert.ok(!linesForTrade(priced, "Carpentry").some((l) => l.kind === "LIGHT"));
});

test("an AI answer goes through the same editor; unknown finishes, fixtures and rooms are dropped", () => {
  const go = (changes: unknown[]) => { const c = readDesignChange(JSON.stringify({ changes, reply: "", notDone: [] }), plan()); return { ...c, d: applyDesignPatch(plan(), c.ops).data }; };
  const r = go([{ do: "surface", rooms: ["living", "bed2"], part: "walls", finish: "paint", colours: ["#a3b19b"] }, { do: "light", rooms: ["living"], fixture: "PENDANT", count: 2, at: "dining", kelvin: 99999 }, { do: "surface", rooms: ["kitchen"], part: "floor", finish: "marble", size: 1200 }]);
  assert.equal(r.ignored, 0);
  assert.deepEqual(r.done, ["Walls of Living and dining and Bedroom 2: sage green paint.", "Added 2 pendant lights (cool, 6,500 K) at the dining table in Living and dining.", "Floor of Kitchen: white marble, 1,200 mm.", "Lights show the look only: an electrician plans the wiring."]);
  assert.equal(go([{ do: "surface", rooms: ["living"], part: "floor", finish: "lava" }, { do: "surface", rooms: ["attic"], part: "floor", finish: "marble" }, { do: "surface", rooms: ["living"], part: "ceiling", finish: "marble" }, { do: "light", rooms: ["living"], fixture: "LASER" }, { do: "light", rooms: ["living"] }, { do: "surface", rooms: ["living"], part: "walls", finish: "paint", colours: ["url(x)"] }]).ignored, 6);
});

test("day, evening and night are ways to look, not changes to the design", () => {
  assert.deepEqual(["Show it at night", "how does it look in the evening?", "show me the day view", "night", "add a lamp for the night", "add a bedside table for night reading", "make the sofa bigger", "show me warm lights at night"].map(timeIn), ["NIGHT", "EVENING", "DAY", "NIGHT", null, null, null, null]);
});

test("finishes: every kind has a name, complete colours and passes its own checks", () => {
  for (const id of FINISH_IDS) {
    assert.ok(finishText({ finishId: id }).length > 3);
    assert.equal(fullFinish({ finishId: id }).colours.length, 3);
    for (const part of SURFACE_PARTS) if (part === "walls" || FINISHES[id].material !== "PAINT") assert.deepEqual(checkDesign(applyDesignPatch(plan(), [{ op: "setSurface", roomId: "living", part, finish: { finishId: id } }]).data).errors, []);
  }
  assert.deepEqual(["#FFFFFF", "#101010", "#A3B19B", "#7A5239"].map((c) => colourName(c)), ["white", "black", "sage green", "walnut"]);
  const [kitchen, living] = ["kitchen", "living"].map((id) => plan().rooms.find((r) => r.id === id)!), palette = { floor: "#111111", tile: "#222222" };
  assert.deepEqual([surfaceOf(kitchen!, "floor", palette).finish.colours, surfaceOf(living!, "floor", palette).finish.colours, surfaceOf(living!, "floor", palette).chosen], [["#222222"], ["#111111"], false]);
  assert.ok(Object.values(FIXTURES).every((f) => f.kelvin >= 2200));
});

test("a surface step writes only a floor or walls, whatever it calls the part", () => {
  const { data } = applyDesignPatch(plan(), [{ op: "setSurface", roomId: "living", part: "__proto__" as "floor", finish: { finishId: "marble" } }]);
  assert.deepEqual(data, plan());
});
