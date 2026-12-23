import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, checkDesign, compassSide, footprint, templateById, type DesignData } from "../src/design.ts";
import { conditionNotes, designFromInspection, notesForChange } from "../src/design-report.ts";
import { compassIn, readDesignRequest, requestNotes } from "../src/design-requests.ts";
import type { Finding } from "../src/property.ts";

const flat = templateById("2bhk")!.data;
function say(d: DesignData, text: string) {
  const r = readDesignRequest(d, text), next = applyDesignPatch(d, r.ops);
  assert.deepEqual(next.problems, []);
  assert.deepEqual(checkDesign(next.data, { base: d }).errors, [], text);
  return { data: next.data, done: r.done, notes: requestNotes(r), rulesOnly: r.rulesOnly };
}
const damp = (location: string): Finding => ({ id: "F", title: "Possible moisture intrusion", system: "Plumbing", location, summary: "", severity: "MEDIUM", confidence: { band: "MEDIUM", basis: "" }, verification: "INSPECTOR_OBSERVED", issue: "ISSUE_IDENTIFIED", estimate: null, professionalReview: "REQUIRED", recommendation: "", evidence: [], conclusionChain: [] });

test("compass directions turn with the plan", () => {
  assert.deepEqual((["N", "E", "S", "W"] as const).map((d) => compassSide(d, "N")), ["N", "E", "S", "W"]);
  assert.deepEqual((["N", "E", "S", "W"] as const).map((d) => compassSide(d, "E")), ["E", "S", "W", "N"]);
  assert.equal(compassIn("the northern wall"), "N");
  for (const t of ["north-east corner", "northeast wall", "the left wall"]) assert.equal(compassIn(t), null, t);
});

test("north is said in many ways", () => {
  for (const [text, side] of [["North is at the top", "N"], ["north is to the right", "E"], ["North is down", "S"], ["The left side faces north", "W"], ["The left side of the plan faces east", "S"], ["The top wall of the kitchen faces west", "E"]] as const) {
    const r = say(flat, text);
    assert.equal(r.data.north, side, text);
    assert.equal(r.notes, "", text);
    assert.equal(r.rulesOnly, true);
  }
  assert.match(say(say(flat, "North is at the top").data, "North is at the top").notes, /already at the top/);
});

test("the main door's direction is enough, when there is one door outside", () => {
  // The 2BHK's one outside door is on the right of the plan.
  assert.equal(say(flat, "The main door faces north").data.north, "E");
  const bare: DesignData = { ...flat, openings: [] };
  assert.match(say(bare, "The main door faces east").notes, /no main door yet/);
  const one: DesignData = { ...flat, openings: [{ id: "m", roomId: "living", kind: "DOOR", wall: "W", offset: 200, width: 1000 }] };
  assert.equal(say(one, "The main door faces east").data.north, "S");
});

test("walls and rooms can be named by direction once north is known, and are asked about until then", () => {
  assert.match(say(flat, "Add a window to the west wall of the living room").notes, /where north is yet.*North is at the top/);
  const turned = say(flat, "North is to the right").data; // so the top faces west
  const free: DesignData = { ...turned, openings: [] };
  const r = say(free, "Add a window to the west wall of the living room");
  assert.equal(r.data.openings[0]?.wall, "N", r.notes);
  assert.match(say(free, "Add a window to the north-east wall of the living room").notes, /Say one direction/);
  const home = designFromInspection([["Living room", "5", "4"], ["Kitchen", "3", "3"]].map(([room, lengthM, widthM]) => ({ id: room!, room: room!, lengthM: lengthM!, widthM: widthM!, heightM: "" })))!;
  assert.match(say(home, "The kitchen is north of the living room").notes, /where north is yet/);
  const joined = say(say(home, "North is at the bottom").data, "The kitchen is north of the living room").data;
  const [living, kitchen] = joined.rooms;
  assert.equal(kitchen!.y, living!.y + living!.depth);
});

test("words about light and views do not set north", () => {
  for (const t of ["A north facing 2BHK in light oak", "Add a desk facing east", "The kitchen is on the left"]) assert.equal(say(flat, t).data.north, undefined, t);
});

test("a finding on a compass wall is shown on the right wall, for the furniture that stands there", () => {
  const bed = flat.rooms.find((r) => r.id === "master")!;
  const items = flat.items.filter((i) => i.roomId === bed.id);
  const at = (d: DesignData) => conditionNotes(d, [damp("Master bedroom · North wall")])[0]!;
  const blind = at(flat);
  assert.equal(blind.wall, null);
  assert.equal(blind.itemIds.length, items.filter((i) => /BED|WARDROBE/.test(i.type)).length, "any wall, until north is known");
  assert.match(blind.advice, /Mark where north is/);
  for (const north of ["N", "E", "S", "W"] as const) {
    const n = at({ ...flat, north });
    assert.equal(n.wall, north);
    assert.match(n.advice, /On this plan the north wall is the (top|right|bottom|left) wall of Master bedroom\./);
    for (const id of n.itemIds) {
      const f = footprint(items.find((i) => i.id === id)!);
      const gap = { N: f.y - bed.y, S: bed.y + bed.depth - f.y - f.h, W: f.x - bed.x, E: bed.x + bed.width - f.x - f.w }[north];
      assert.ok(gap <= 150, `${id} ${north} ${gap}`);
    }
  }
  assert.equal(conditionNotes({ ...flat, north: "N" }, [damp("Master bedroom, north-east wall")])[0]!.wall, null, "between two walls: not guessed");
});

test("a loose room is not marked: it may still be the wrong way round", () => {
  const home = designFromInspection([["Living room", "5", "4"], ["Kitchen", "3", "3"]].map(([room, lengthM, widthM]) => ({ id: room!, room: room!, lengthM: lengthM!, widthM: widthM!, heightM: "" })))!;
  const loose = conditionNotes({ ...home, north: "N" }, [damp("Kitchen · North wall")])[0]!;
  assert.equal(loose.wall, null);
  assert.match(loose.advice, /Join Kitchen to the other rooms/);
  const joined = say({ ...home, north: "N" }, "The kitchen is to the right of the living room").data;
  assert.equal(conditionNotes(joined, [damp("Kitchen · North wall")])[0]!.wall, "N");
});

test("moving something to the damp wall is pointed out, in the same room too", () => {
  const room = flat.rooms.find((r) => r.id === "master")!;
  const desk = { id: "k", roomId: "master", type: "DESK" as const, name: "Study desk", x: room.x + 400, y: room.y + room.depth - 600, width: 1000, depth: 600, height: 750, rotation: 0 as const, status: "PROPOSED" as const, finish: null };
  const before: DesignData = { ...flat, north: "N", items: [desk] }, after: DesignData = { ...before, items: [{ ...desk, y: room.y }] };
  const f = [damp("Master bedroom · North wall")];
  assert.match(notesForChange(conditionNotes(after, f), before), /study desk against it/);
  assert.equal(notesForChange(conditionNotes(after, f), after), "");
  assert.equal(notesForChange(conditionNotes(before, f), before), "");
});

test("furniture goes to the wall that was named, or the reply says why not", () => {
  const d = say(flat, "North is at the top").data, r = d.rooms.find((x) => x.id === "bed2")!;
  const robe = (x: DesignData) => footprint(x.items.find((i) => i.roomId === "bed2" && i.type === "WARDROBE")!);
  for (const wall of ["left", "right", "top", "bottom", "west", "east"]) {
    const m = say(d, `Move the wardrobe in bedroom 2 to the ${wall} wall`), f = robe(m.data);
    if (!m.done.length) { assert.match(m.notes, /no free place/); continue; }
    const side = { left: f.x - r.x, west: f.x - r.x, right: r.x + r.width - f.x - f.w, east: r.x + r.width - f.x - f.w, top: f.y - r.y, bottom: r.y + r.depth - f.y - f.h }[wall]!;
    assert.ok(side <= 1, `${wall}: ${m.done} ${side}`);
    assert.equal(m.notes, "");
  }
  assert.match(say(flat, "Move the wardrobe in bedroom 2 to the north wall").notes, /where north is yet/);
  const added = say(d, "Add a bookshelf against the south wall of the living room");
  assert.match(added.done.join() + added.notes, /on the bottom wall of Living and dining|no free place on the bottom wall/);
  assert.match(say(d, "Move the wardrobe in bedroom 2 against the wall").notes, /against the wall/, "which wall was not said");
});

test("“away from the north wall” clears the wall", () => {
  const room = flat.rooms.find((r) => r.id === "master")!;
  const robe = { id: "k", roomId: "master", type: "WARDROBE" as const, name: "Wardrobe", x: room.x, y: room.y, width: 1200, depth: 600, height: 2100, rotation: 0 as const, status: "PROPOSED" as const, finish: null };
  const d: DesignData = { ...flat, north: "N", openings: [], items: [robe] };
  const m = say(d, "Move the wardrobe away from the north wall");
  assert.equal(m.notes, "");
  assert.match(m.done[0]!, /away from the top wall of Master bedroom, to the (left|right|bottom) wall/);
  assert.deepEqual(conditionNotes(m.data, [damp("Master bedroom · North wall")])[0]!.itemIds, []);
});
