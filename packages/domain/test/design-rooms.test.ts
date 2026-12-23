import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, checkDesign, footprint, openingsAt, roomGroups, sharedWall, templateById, type DesignData } from "../src/design.ts";
import { arrangementOps, moveRoomOps, snapRoom } from "../src/design-rooms.ts";
import { designFromInspection } from "../src/design-report.ts";
import { readDesignRequest, requestNotes } from "../src/design-requests.ts";

const HOME = designFromInspection([["Living room", "5.6", "4.2"], ["Kitchen", "3.1", "2.6"], ["Primary bedroom", "4.2", "3.65"], ["Bedroom 2", "3.6", "3.3"], ["Bathroom", "2.4", "1.5"]].map(([room, lengthM, widthM]) => ({ id: room!, room: room!, lengthM: lengthM!, widthM: widthM!, heightM: "2.9" })))!;
const room = (d: DesignData, name: string) => d.rooms.find((r) => r.name === name)!;
/** Says it, checks it is a valid design, and returns it with the reply. */
function say(d: DesignData, text: string) {
  const r = readDesignRequest(d, text), next = applyDesignPatch(d, r.ops);
  assert.deepEqual(next.problems, []);
  assert.deepEqual(checkDesign(next.data, { base: HOME }).errors, [], text);
  return { data: next.data, done: r.done, notes: requestNotes(r) };
}
const codes = (d: DesignData) => checkDesign(d, { base: d }).warnings.map((w) => w.code);

test("a home is joined up by saying where the rooms are; sizes and furniture stay", () => {
  const r = say(HOME, "The kitchen is to the right of the living room, the primary bedroom is below the living room and bedroom 2 is to the right of the primary bedroom. The bathroom is next to bedroom 2.");
  assert.equal(r.notes, "", r.notes);
  assert.equal(r.done.length, 4, r.done.join("|"));
  const d = r.data;
  assert.equal(sharedWall(room(d, "Living room"), room(d, "Kitchen"))?.wall, "E");
  assert.equal(sharedWall(room(d, "Living room"), room(d, "Primary bedroom"))?.wall, "S");
  assert.equal(roomGroups(d.rooms).length, 1);
  assert.equal(d.layout, "BY_OWNER");
  for (const x of d.rooms) { const was = room(HOME, x.name); assert.deepEqual([x.width, x.depth, x.measurement], [was.width, was.depth, "INSPECTOR"]); }
  assert.equal(d.items.length, HOME.items.length);
  assert.ok(checkDesign(d, { base: d }).warnings.some((w) => /You arranged these rooms/.test(w.message)));
  assert.ok(codes(d).includes("no-door"));
});

test("the first room placed pushes loose rooms out of the way, and it is not a floor plan yet", () => {
  const { data } = say(HOME, "Put the bathroom to the left of bedroom 2");
  assert.equal(data.layout, "SIDE_BY_SIDE");
  assert.ok(sharedWall(room(data, "Bedroom 2"), room(data, "Bathroom")));
  assert.equal(roomGroups(data.rooms).length, 4);
});

test("“it” is the room just talked about; an unclear room is asked about", () => {
  const r = say(HOME, "The kitchen is right of the living room and the bathroom is below it");
  assert.equal(sharedWall(room(r.data, "Kitchen"), room(r.data, "Bathroom"))?.wall, "S");
  assert.match(say(HOME, "The bedroom is below the living room").notes, /Which room do you mean: Primary bedroom or Bedroom 2\?/);
});

test("a finished plan is not rearranged by accident", () => {
  const flat = templateById("2bhk")!.data;
  const r = readDesignRequest(flat, "Put the kitchen to the left of the passage");
  assert.deepEqual(r.ops, []);
  assert.match(r.notes[0]!, /Living and dining is there/);
});

test("turning a room turns its doors, windows and furniture with it", () => {
  const joined = say(say(HOME, "The kitchen is to the right of the living room").data, "Add a window to the right wall of the kitchen").data;
  const before = room(joined, "Kitchen"), { data } = say(joined, "Turn the kitchen");
  const after = room(data, "Kitchen");
  assert.deepEqual([after.width, after.depth], [before.depth, before.width]);
  assert.equal(data.openings[0]!.wall, "S");
  let four = joined;
  for (let i = 0; i < 4; i++) four = applyDesignPatch(four, [{ op: "turnRoom", id: before.id }]).data;
  assert.deepEqual(four, joined, "four quarter turns change nothing");
});

test("a door goes between two rooms that touch, and furniture makes way", () => {
  const joined = say(HOME, "The primary bedroom is to the right of the living room").data;
  const r = say(joined, "Add a door between the living room and the primary bedroom");
  const o = r.data.openings[0]!;
  assert.deepEqual([o.kind, o.wall, o.width], ["DOOR", "E", 900]);
  assert.equal(openingsAt(r.data, room(r.data, "Primary bedroom")).length, 1, "it is the bedroom's door too");
  // Nothing stands in the doorway on either side.
  const x = room(r.data, "Living room").x + 5600, y = room(r.data, "Living room").y + o.offset;
  for (const i of r.data.items) { const f = footprint(i); assert.ok(!(f.x < x + 800 && f.x + f.w > x - 800 && f.y < y + 900 && f.y + f.h > y), `${i.name} is clear`); }
  assert.match(say(HOME, "Add a door between the living room and the kitchen").notes, /do not touch/);
});

test("windows: asks which wall, refuses inside walls, takes a size, never guesses north", () => {
  const joined = say(HOME, "The kitchen is to the right of the living room").data;
  assert.match(say(joined, "Add a window to bedroom 2").notes, /Which wall of Bedroom 2 .*top, right, bottom or left/);
  assert.match(say(joined, "Add a window to the left wall of the kitchen").notes, /shared with Living room/);
  assert.match(say(joined, "Add a window to the north wall of the kitchen").notes, /does not know where north is yet/);
  const r = say(joined, "Add a 1.5 m window on the right wall of the kitchen, and a main door on the left wall of the living room");
  assert.deepEqual(r.data.openings.map((o) => [o.kind, o.wall, o.width]), [["WINDOW", "E", 1500], ["DOOR", "W", 1000]]);
  const gone = say(r.data, "Remove the window in the kitchen");
  assert.deepEqual(gone.data.openings.map((o) => o.kind), ["DOOR"]);
  const two = say(say(joined, "Add a window to the top wall of bedroom 2").data, "Add a window to the left wall of bedroom 2").data;
  assert.match(say(two, "Remove the window in bedroom 2").notes, /Which window/);
});

test("requests about furniture near doors and windows are still about furniture", () => {
  const r = readDesignRequest(templateById("2bhk")!.data, "Add a study desk to bedroom 2 near the window");
  assert.equal(r.rulesOnly, false);
  assert.equal(r.ops[0]?.op, "addItem");
  assert.deepEqual(readDesignRequest(templateById("2bhk")!.data, "Make the windows bigger").ops, []);
  assert.deepEqual(readDesignRequest(templateById("2bhk")!.data, "Don't add a door to the kitchen").ops, []);
});

test("a window that ends up inside the home is pointed out", () => {
  const d = say(HOME, "Add a window to the right wall of the living room").data;
  assert.ok(!codes(d).includes("window-inside"));
  const joined = say(d, "The bathroom is to the right of the living room").data;
  const { from, to } = sharedWall(room(joined, "Living room"), room(joined, "Bathroom"))!;
  assert.equal(codes(joined).includes("window-inside"), to - from > 1500 && joined.openings[0]!.offset < 1500);
  for (const t of ["1bhk", "2bhk"]) assert.ok(!checkDesign(templateById(t)!.data).warnings.some((w) => ["window-inside", "no-door"].includes(w.code)));
});

test("dragging: edges snap, joined rooms are never covered, loose ones make way", () => {
  const living = room(HOME, "Living room"), kitchen = room(HOME, "Kitchen");
  const at = snapRoom(HOME, kitchen.id, living.x + living.width + 180, living.y - 120);
  assert.deepEqual(at, { x: living.x + living.width, y: living.y });
  const to = moveRoomOps(HOME, kitchen.id, at.x, at.y);
  assert.ok("ops" in to);
  const joined = applyDesignPatch(HOME, to.ops).data;
  assert.deepEqual(checkDesign(joined, { base: HOME }).errors, []);
  const onto = moveRoomOps(joined, room(joined, "Bathroom").id, living.x + 500, living.y + 500);
  assert.equal("blockedBy" in onto && onto.blockedBy.name, "Living room");
  const over = room(joined, "Bedroom 2"), pushed = moveRoomOps(joined, room(joined, "Bathroom").id, over.x + 100, over.y + 100);
  assert.ok("ops" in pushed && pushed.ops.length > 1);
  assert.deepEqual(checkDesign(applyDesignPatch(joined, pushed.ops).data, { base: HOME }).errors, []);
});

test("the master bathroom is never taken for the other bathroom, and a room is not turned “into” something", () => {
  const home = designFromInspection(["Primary bedroom", "Primary bathroom", "Bathroom"].map((name) => ({ id: name, room: name, lengthM: "3", widthM: "2.5", heightM: "" })))!;
  assert.deepEqual(readDesignRequest(home, "The master bathroom is to the left of the master bedroom").done, ["Put Primary bathroom to the left of Primary bedroom."]);
  assert.deepEqual(readDesignRequest(home, "Turn the bathroom into a store").ops, []);
});

test("the main door is the one that leads outside", () => {
  let d = say(HOME, "The kitchen is to the right of the living room").data;
  d = say(d, "Add a door between the kitchen and the living room, and a main door on the left wall of the living room").data;
  assert.equal(d.openings.length, 2);
  assert.deepEqual(say(d, "Remove the main door").data.openings.map((o) => o.width), [900]);
});

test("dragging drops a room into a gap it just fits", () => {
  const box = (id: string, x: number, y: number, width: number, depth: number) => ({ id, name: id, type: "OTHER" as const, x, y, width, depth, ceilingHeight: null, measurement: "MANUAL" as const });
  const d: DesignData = { rooms: [box("a", 0, 0, 3000, 4000), box("b", 3000, 0, 3000, 2500), box("c", 0, 4000, 6000, 3000), box("u", 9000, 9000, 2000, 1500)], openings: [], items: [], style: null };
  assert.deepEqual(snapRoom(d, "u", 3080, 2660), { x: 3000, y: 2500 });
});

test("a saved arrangement is the shortest patch that gives the same plan", () => {
  const k = room(HOME, "Kitchen").id;
  let d = HOME;
  for (let i = 0; i < 5; i++) d = applyDesignPatch(d, [{ op: "turnRoom", id: k }, { op: "moveRoom", id: k, x: 9000 + i * 100, y: -4000 }]).data;
  const ops = arrangementOps(HOME, d, { [k]: 5 });
  assert.equal(ops.length, 2);
  assert.deepEqual(applyDesignPatch(HOME, ops).data, d);
});

test("a bathroom door is narrower", () => {
  const d = say(HOME, "The bathroom is to the right of bedroom 2").data;
  assert.equal(say(d, "Add a door between bedroom 2 and the bathroom").data.openings[0]!.width, 750);
});
