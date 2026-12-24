import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, templateById, type DesignData } from "../src/design.ts";
import { finishIn } from "../src/design-finish.ts";
import { readDesignRequest } from "../src/design-requests.ts";
import { finishColour, ownColours } from "../src/design-style.ts";

const home = templateById("2bhk")!.data;
const run = (text: string, data: DesignData = home, selectedId: string | null = null) => { const r = readDesignRequest(data, text, { selectedId }); return { ...r, data: applyDesignPatch(data, r.ops).data }; };
const look = (d: DesignData, type: string) => d.items.filter((i) => i.type === type).map((i) => i.finish);

test("a new piece has the colour that was said", () => {
  for (const [said, type, finish] of [["Add a cream rug", "RUG", "cream"], ["add an armchair in dark green", "ARMCHAIR", "dark green"], ["Add a brown leather armchair to the living room", "ARMCHAIR", "brown leather"], ["add a rug in the living room in navy blue", "RUG", "navy blue"], ["Replace the sofa with a red armchair", "ARMCHAIR", "red"]] as const) {
    const r = run(said);
    assert.deepEqual([look(r.data, type), r.notUnderstood], [[finish], []], said);
  }
  assert.deepEqual(run("Add a cream rug").done, ["Added a cream rug (2,000 mm wide) in Living and dining."]);
  assert.deepEqual(look(run("add 2 dark brown bookshelves to the living room").data, "BOOKSHELF"), ["dark brown", "dark brown"]);
  assert.deepEqual(look(run("Add a rug to the green bedroom").data, "RUG"), [null], "the room is green, not the rug");
});

test("a piece that is there gets a colour, and only that piece", () => {
  for (const said of ["Make the sofa dark green", "dark green sofa", "change the sofa to dark green", "the sofa should be dark green", "I want the sofa in dark green"]) {
    const r = run(said);
    assert.deepEqual([look(r.data, "SOFA"), r.data.items.length, r.data.style], [["dark green"], home.items.length, home.style], said);
  }
  assert.deepEqual(look(run("make it blue", home, "sofa").data, "SOFA"), ["blue"]);
  assert.deepEqual(look(run("Make the wardrobes white").data, "WARDROBE"), ["white", "white"]);
  assert.deepEqual(look(run("make the kitchen cabinets white").data, "KITCHEN_COUNTER"), ["white"]);
  assert.match(run("make the kitchen counter black").notes[0]!, /not the worktop/);
  assert.match(run("make the bed blue").notes[0]!, /Which/);
  const bigger = run("make the sofa bigger and dark green").data.items.find((i) => i.type === "SOFA")!;
  assert.deepEqual([bigger.width > 2200, bigger.finish], [true, "dark green"]);
  assert.equal(run("is the sofa green?").ops.length, 0);
});

test("several pieces, each with its own colour", () => {
  const r = run("Make the sofa dark green and the bed in bedroom 2 blue");
  assert.deepEqual([look(r.data, "SOFA"), look(r.data, "BED_QUEEN")], [["dark green"], ["blue"]]);
  const two = run("add a red armchair and blue rug");
  assert.deepEqual([look(two.data, "ARMCHAIR"), look(two.data, "RUG")], [["red"], ["blue"]]);
});

test("a colour can say which one is meant", () => {
  const two = run("add a red armchair and a blue armchair to the living room").data;
  assert.deepEqual(look(run("remove the red armchair", two).data, "ARMCHAIR"), ["blue"]);
  assert.deepEqual(look(run("make the blue armchair white", two).data, "ARMCHAIR").sort(), ["red", "white"]);
});

test("what the drawings cannot show, and what was not done, is said", () => {
  const r = run("Add a round striped rug");
  assert.ok(r.notes.some((n) => /“striped”/.test(n)) && r.notes.some((n) => /“round”/.test(n)));
  assert.match(run("add a black TV to the living room").notes.join(), /parts list only/);
  assert.deepEqual(run("Add a small sofa to the living room").notes, []);
  assert.ok(run("Add a small armchair to the living room").data.items.at(-1)!.width < 850);
});

test("drawn in that colour: dark and light count, and a walnut bed keeps its bedding", () => {
  assert.equal(finishIn("in Dark Green, please")!.text, "dark green");
  assert.equal(finishIn("near the window"), null);
  assert.notEqual(finishColour("dark brown"), finishColour("brown"));
  assert.notEqual(finishColour("light green"), finishColour("green"));
  assert.deepEqual(ownColours({ type: "BED_KING", finish: "walnut" }).cloth, null);
  assert.deepEqual(ownColours({ type: "BED_KING", finish: "teal" }).wood, null);
  assert.deepEqual(ownColours({ type: "PLANT", finish: "red" }), { wood: null, cloth: null });
});
