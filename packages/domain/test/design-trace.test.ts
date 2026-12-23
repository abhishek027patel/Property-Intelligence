import { test } from "node:test";
import assert from "node:assert/strict";
import { ideasFor } from "../src/design-ideas.ts";
import { readDesignRequest } from "../src/design-requests.ts";
import { dropRoom, editRoom, EMPTY_TRACE, freeCorner, lengthIn, traceOpening, traceOps, traceRoom, traceScale, type Trace } from "../src/design-trace.ts";
import { applyDesignPatch, checkDesign, designLabels, sharedWall, templateById } from "../src/design.ts";

const ok = (r: { trace: Trace } | { problem: string }): Trace => { assert.ok("trace" in r, "problem" in r ? r.problem : ""); return r.trace; };
const p = (x: number, y: number) => ({ x, y });
/** Two rooms with a wall's thickness between them, as people draw them. */
const two = () => ok(traceRoom(ok(traceRoom(EMPTY_TRACE, "a", "Living room", p(1000, 1000), p(6004, 5000))), "b", "Master bedroom", p(6150, 1060), p(9700, 4930)));

test("one known length gives the scale", () => {
  assert.equal(traceScale(p(0, 0), p(300, 400), 5000), 10);
  assert.equal(traceScale(p(0, 0), p(2, 2), 5000), null);
  assert.deepEqual(["3.6", "3.6 m", "3600", "360 cm", "12 ft", "11'10\"", "11 ft 10 in", "0", "about 3"].map(lengthIn), [3600, 3600, 3600, 3600, 3658, 3607, 3607, null, null]);
});

test("rooms drawn beside each other share one wall; one over another is refused", () => {
  const t = two(), [a, b] = t.rooms;
  assert.deepEqual([b!.x, b!.y, b!.depth, b!.type, b!.measurement], [6000, 1000, 4000, "BEDROOM", "ESTIMATED"]);
  assert.equal(sharedWall(a!, b!)?.wall, "E");
  assert.ok("problem" in traceRoom(t, "c", "Kitchen", p(3000, 3000), p(8000, 8000)));
  assert.ok("problem" in traceRoom(t, "c", "Kitchen", p(0, 0), p(200, 200)));
});

test("a printed size moves the rooms that are joined to it", () => {
  const t = ok(editRoom(two(), "a", { width: 5400 }));
  assert.deepEqual([t.rooms[0]!.width, t.rooms[1]!.x], [5400, 6400]);
  assert.ok("problem" in editRoom(t, "a", { x: 4000 }));
  assert.equal(ok(editRoom(t, "a", { name: "Kitchen" })).rooms[0]!.type, "KITCHEN");
});

test("doors and windows go on the nearest wall, windows only outside, never two in one place", () => {
  let t = ok(traceOpening(two(), "d", "DOOR", p(6080, 3000)));
  assert.equal(t.openings[0]!.width, 900);
  assert.ok("problem" in traceOpening(t, "e", "DOOR", p(6000, 3100)));
  assert.ok("problem" in traceOpening(t, "e", "WINDOW", p(6000, 1700)));
  assert.ok("problem" in traceOpening(t, "e", "WINDOW", p(3500, 3000)));
  t = ok(traceOpening(t, "w", "WINDOW", p(3500, 950)));
  assert.deepEqual([t.openings[1]!.wall, t.openings[1]!.offset], ["N", 1900]);
  assert.equal(dropRoom(t, "a").openings.length, 0 + t.openings.filter((o) => o.roomId !== "a").length);
});

test("the drawing becomes an ordinary design that says it is approximate, and the chat can furnish it", () => {
  const made = traceOps(ok(traceOpening(two(), "d", "DOOR", p(6000, 3000))));
  assert.ok("ops" in made);
  assert.equal(made.summary, "You drew 2 rooms, 1 door and 0 windows from your floor plan.");
  const { data, problems } = applyDesignPatch(templateById("blank")!.data, made.ops);
  assert.deepEqual([problems, checkDesign(data).errors, designLabels(data), data.rooms[0]!.x, data.rooms[0]!.y], [[], [], ["CONCEPTUAL", "APPROXIMATE"], 0, 0]);
  const ideas = ideasFor({ data });
  assert.ok(ideas.includes("Add a sofa in the living room") && ideas.includes("Add a king bed in the master bedroom"), ideas.join());
  for (const i of ideas) assert.ok(readDesignRequest(data, i).ops.length, i);
  assert.ok("problem" in traceOps(EMPTY_TRACE));
  assert.deepEqual(freeCorner(two()), { x: 9700, y: 1000 });
});
