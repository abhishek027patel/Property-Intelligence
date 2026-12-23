import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, checkDesign, designLabels, templateById } from "../src/design.ts";
import { conditionNotes, designFromInspection, measuredRooms, notesForChange, roomForLocation } from "../src/design-report.ts";
import { readDesignBrief, readDesignRequest } from "../src/design-requests.ts";
import type { Finding } from "../src/property.ts";
import type { RoomDimension } from "../src/inspection.ts";

const dim = (room: string, lengthM: string, widthM: string, heightM = "2.9"): RoomDimension => ({ id: room, room, lengthM, widthM, heightM });
const HOME = [dim("Living room", "5.6", "4.2"), dim("Kitchen", "3.1", "2.6"), dim("Primary bedroom", "4.2", "3.65"), dim("Bedroom 2", "3.6", "3.3"), dim("Bathroom", "2.4", "1.5"), dim("Utility", "1.8", "1.4")];
const finding = (o: Partial<Finding>): Finding => ({
  id: "F-1", title: "Possible moisture intrusion", system: "Plumbing", location: "Primary bedroom · North wall", summary: "", severity: "MEDIUM", confidence: { band: "MEDIUM", basis: "" }, verification: "INSPECTOR_OBSERVED",
  issue: "ISSUE_IDENTIFIED", estimate: null, professionalReview: "REQUIRED", recommendation: "", evidence: [], conclusionChain: [], ...o,
});

test("rooms keep the inspector's exact sizes, never touch, and the design says the arrangement is not known", () => {
  const d = designFromInspection(HOME)!;
  const p = d.rooms.find((r) => r.name === "Primary bedroom")!;
  assert.deepEqual([p.width, p.depth, p.ceilingHeight, p.measurement, p.type], [4200, 3650, 2900, "INSPECTOR", "BEDROOM"]);
  const check = checkDesign(d, { base: d });
  assert.deepEqual(check.errors, []);
  assert.ok(check.warnings.some((w) => w.code === "arrangement"));
  assert.deepEqual(designLabels(d), ["CONCEPTUAL"]);
  assert.deepEqual(d.openings, [], "no invented doors or windows");
  for (const a of d.rooms) for (const b of d.rooms) if (a !== b) assert.ok(a.x + a.width + 800 <= b.x || b.x + b.width + 800 <= a.x || a.y + a.depth + 800 <= b.y || b.y + b.depth + 800 <= a.y, `${a.name} and ${b.name} are apart`);
  assert.ok(d.items.some((i) => i.roomId === p.id && i.type === "BED_QUEEN"));
});

test("changes keep the sizes, the measurement and the arrangement notice", () => {
  const d = designFromInspection(HOME)!;
  const r = readDesignRequest(d, "Add a study desk to the master bedroom and use light oak");
  const next = applyDesignPatch(d, r.ops);
  assert.equal(next.data.layout, "SIDE_BY_SIDE");
  assert.deepEqual(next.data.rooms, d.rooms);
  assert.equal(next.data.items.at(-1)!.roomId, "room-3", "master and primary are the same room");
  assert.deepEqual(checkDesign(next.data, { base: d }).errors, []);
});

test("unusable measurements are left out; none at all is null", () => {
  assert.deepEqual(measuredRooms([dim("A", "", "3"), dim("B", "0", "3"), dim("C", "abc", "3"), dim("D", "99", "3"), dim("Hall", "4", "3", "x")]).map((r) => [r.name, r.ceilingHeight]), [["Hall", null]]);
  assert.equal(designFromInspection([]), null);
  assert.deepEqual(measuredRooms([dim("Bedroom", "3", "3"), dim("bedroom", "3", "3")]).map((r) => r.name), ["Bedroom", "bedroom 2"]);
});

test("a tiny home gets only what fits", () => {
  const d = designFromInspection([dim("Bedroom", "1.6", "1.5")])!;
  assert.deepEqual(checkDesign(d, { base: d }).errors, []);
});

test("damp names the furniture at risk, and does not pretend to know which wall", () => {
  const d = designFromInspection(HOME)!;
  const [n] = conditionNotes(d, [finding({})]);
  assert.equal(n!.roomName, "Primary bedroom");
  assert.match(n!.advice, /Fix the cause and let the wall dry before you put the queen bed and wardrobe here\..*names the north wall\. Join Primary bedroom to the other rooms/);
  assert.equal(n!.itemIds.length, 2);
  assert.deepEqual([n!.severity, n!.verification, n!.professionalReview], ["MEDIUM", "INSPECTOR_OBSERVED", "REQUIRED"], "kept as separate facts");
});

test("electrical, structural and other findings", () => {
  const d = designFromInspection(HOME)!;
  const notes = conditionNotes(d, [
    finding({ id: "E", title: "Kitchen socket under-rated", system: "Electrical", location: "Kitchen" }),
    finding({ id: "S", title: "Diagonal crack", system: "Structure", location: "Living room, east wall" }),
    finding({ id: "O", title: "Sealant deterioration", system: "Exterior", location: "Terrace", recommendation: "Plan preventive maintenance." }),
  ]);
  assert.match(notes[0]!.advice, /electrician.*kitchen counter and refrigerator/);
  assert.match(notes[1]!.advice, /qualified engineer/);
  assert.deepEqual([notes[2]!.roomId, notes[2]!.advice], [null, "The report recommends: plan preventive maintenance."]);
});

test("settled findings are left out; a repair that is not checked yet stays", () => {
  const d = designFromInspection(HOME)!;
  const issues = ["NO_ISSUE_OBSERVED", "REMEDIATION_COMPLETED", "COMPLETION_VERIFIED", "WARRANTY_VERIFIED"] as const;
  assert.deepEqual(conditionNotes(d, issues.map((issue) => finding({ id: issue, issue }))).map((n) => n.findingId), ["REMEDIATION_COMPLETED"]);
});

test("a location is matched to a room only when it is clear", () => {
  const rooms = templateById("2bhk")!.data.rooms;
  assert.equal(roomForLocation(rooms, "Primary bedroom · North wall")?.id, "master");
  assert.equal(roomForLocation(rooms, "Kitchen sink")?.id, "kitchen");
  assert.equal(roomForLocation(rooms, "Bedroom 2, window")?.id, "bed2");
  assert.equal(roomForLocation(rooms, "Living and dining, window wall")?.id, "living");
  for (const l of ["Bedroom 3", "Bedroom", "Terrace", "", "Living room balcony", "Bedroom 2, wall shared with the bathroom", "Kitchen, exterior wall"]) assert.equal(roomForLocation(rooms, l), null, l);
});

test("a change is told about a finding only when it puts something new there", () => {
  const d = designFromInspection(HOME)!, f = [finding({})];
  const add = applyDesignPatch(d, readDesignRequest(d, "Add a study desk to the primary bedroom").ops).data;
  assert.match(notesForChange(conditionNotes(add, f), d), /^The report has a finding in Primary bedroom: possible moisture intrusion\. Fix the cause/);
  const other = applyDesignPatch(d, readDesignRequest(d, "Add a study desk to bedroom 2").ops).data;
  assert.equal(notesForChange(conditionNotes(other, f), d), "");
});

test("a brief about a measured home uses its rooms, not a template", () => {
  const d = designFromInspection(HOME)!;
  const b = readDesignBrief("A calm 3BHK in light oak", () => assert.fail("no template"), d);
  assert.equal(b.templateNote, null);
  assert.equal(applyDesignPatch(d, b.result.ops).data.rooms.length, HOME.length);
});
