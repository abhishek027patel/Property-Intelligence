import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyDesignPatch,
  checkDesign,
  DESIGN_LIMITS,
  DESIGN_TEMPLATES,
  designLabels,
  designSummary,
  designTitleProblem,
  frontZone,
  ITEM_TYPES,
  templateById,
  type DesignData,
  type DesignItem,
} from "../src/design.ts";

const twoBhk = () => structuredClone(templateById("2bhk")!.data);
const codes = (xs: { code: string }[]) => xs.map((x) => x.code).sort();

test("every platform template passes the checks", () => {
  for (const t of DESIGN_TEMPLATES) assert.deepEqual(checkDesign(t.data).errors, [], t.id);
});

test("in the home templates every room has a way in, and living rooms, bedrooms and kitchens have a window", () => {
  for (const t of DESIGN_TEMPLATES.filter((x) => x.data.rooms.length > 1)) {
    // A door belongs to one room but opens into the room on the other side of the wall too.
    const reaches = (o: (typeof t.data.openings)[number]) => {
      const r = t.data.rooms.find((x) => x.id === o.roomId)!;
      const along = o.offset + o.width / 2;
      const [x, y] = o.wall === "N" ? [r.x + along, r.y] : o.wall === "S" ? [r.x + along, r.y + r.depth] : o.wall === "W" ? [r.x, r.y + along] : [r.x + r.width, r.y + along];
      return t.data.rooms.filter((q) => x >= q.x - 1 && x <= q.x + q.width + 1 && y >= q.y - 1 && y <= q.y + q.depth + 1).map((q) => q.id);
    };
    const doors = t.data.openings.filter((o) => o.kind !== "WINDOW").map(reaches);
    // Walk from the front door: the opening that leads outside (only one room touches it).
    const seen = new Set(doors.filter((d) => d.length === 1).flat());
    assert.equal(seen.size, 1, `${t.id}: one front door`);
    for (let grew = true; grew; ) { grew = false; for (const d of doors) if (d.some((x) => seen.has(x))) for (const x of d) if (!seen.has(x)) { seen.add(x); grew = true; } }
    assert.deepEqual(t.data.rooms.filter((r) => !seen.has(r.id)).map((r) => r.name), [], t.id);
    for (const r of t.data.rooms.filter((x) => ["LIVING", "BEDROOM", "KITCHEN"].includes(x.type))) assert.ok(t.data.openings.some((o) => o.kind === "WINDOW" && o.roomId === r.id), `${t.id}: ${r.name} window`);
  }
});

test("the 2BHK template adds up to 80 m² and is approximate until measured", () => {
  const d = twoBhk();
  assert.equal(designSummary(d).areaM2, 80);
  assert.deepEqual(designLabels(d), ["CONCEPTUAL", "APPROXIMATE"]);
  assert.ok(checkDesign(d).warnings.some((w) => w.code === "approximate"));
});

test("items outside their room or overlapping are errors", () => {
  const d = twoBhk();
  const sofa = d.items.find((i) => i.id === "sofa")!;
  sofa.x = 4000; // now runs past the living room wall (x 0–5600 with width 2200)
  assert.ok(codes(checkDesign(d).errors).includes("outside-room"));
  sofa.x = 800; sofa.y = 1200; sofa.width = 3500; // over the dining table
  assert.ok(codes(checkDesign(d).errors).includes("item-overlap"));
});

test("rugs may lie under furniture", () => {
  const d = twoBhk();
  d.items.push({ id: "rug", roomId: "living", type: "RUG", name: "Rug", x: 700, y: 2600, width: 2400, depth: 1600, height: 10, rotation: 0, status: "PROPOSED", finish: null });
  assert.deepEqual(checkDesign(d).errors, []);
});

test("rotation swaps width and depth on the plan", () => {
  const i = { x: 100, y: 200, width: 2000, depth: 600, rotation: 90 } as const;
  const z = frontZone({ ...ITEM_TYPES.WARDROBE, id: "w", roomId: "r", type: "WARDROBE", name: "W", status: "PROPOSED", finish: null, ...i }, 600);
  assert.deepEqual(z, { x: -500, y: 200, w: 600, h: 2000 });
});

test("a wardrobe against a wall facing the wall gets a door-space warning, never an error", () => {
  const d = twoBhk();
  const wr = d.items.find((i) => i.id === "mwr")!;
  wr.rotation = 180; // front now faces −y, straight into the passage wall
  const c = checkDesign(d);
  assert.deepEqual(c.errors, []);
  assert.ok(c.warnings.some((w) => w.code === "front-clearance" && w.ids.includes("mwr")));
});

test("rooms may not overlap and sizes must be sensible", () => {
  const d = twoBhk();
  d.rooms[1]!.x = 5000;
  assert.ok(codes(checkDesign(d).errors).includes("room-overlap"));
  const e = twoBhk();
  e.rooms[0]!.width = 0;
  assert.ok(codes(checkDesign(e).errors).includes("room-size"));
});

test("an inspector measurement cannot be invented or edited, only kept", () => {
  const base = twoBhk();
  base.rooms[0]!.measurement = "INSPECTOR";
  // invented in an edit
  const fake = twoBhk();
  fake.rooms[0]!.measurement = "INSPECTOR";
  assert.ok(codes(checkDesign(fake, { base: twoBhk() }).errors).includes("measurement-source"));
  // kept unchanged from a version the platform measured
  assert.deepEqual(checkDesign(structuredClone(base), { base }).errors, []);
  // moved on the plan: the inspector measures sizes, not where a room is
  const shifted = structuredClone(base);
  shifted.rooms[0]!.x -= 300;
  assert.ok(!codes(checkDesign(shifted, { base }).errors).includes("measurement-source"));
  // resized
  const moved = structuredClone(base);
  moved.rooms[0]!.width = 5000;
  assert.ok(codes(checkDesign(moved, { base }).errors).includes("measurement-source"));
  assert.deepEqual(designLabels({ ...base, rooms: base.rooms.map((r) => ({ ...r, measurement: "INSPECTOR" as const })) }), ["CONCEPTUAL"]);
});

test("rooms cannot add up to more than the carpet area", () => {
  assert.ok(codes(checkDesign(twoBhk(), { carpetAreaM2: 70 }).errors).includes("over-area"));
  assert.deepEqual(checkDesign(twoBhk(), { carpetAreaM2: 80 }).errors, []);
});

test("items taller than the ceiling are errors", () => {
  const d = twoBhk();
  d.items.find((i) => i.id === "mwr")!.height = 3200;
  assert.ok(codes(checkDesign(d).errors).includes("too-tall"));
});

test("doors and windows must fit on their wall", () => {
  const d = twoBhk();
  d.openings.push({ id: "w9", roomId: "bath2", kind: "WINDOW", wall: "N", offset: 1200, width: 900 });
  assert.ok(codes(checkDesign(d).errors).includes("opening-outside-wall"));
});

test("duplicate ids and unknown rooms are caught", () => {
  const d = twoBhk();
  d.items.push({ ...d.items[0]!, roomId: "nowhere" });
  assert.deepEqual(codes(checkDesign(d).errors).filter((c) => c !== "item-overlap"), ["duplicate-id", "unknown-room"]);
});

test("patches change only what they name", () => {
  const d = twoBhk();
  const { data, problems } = applyDesignPatch(d, [
    { op: "updateItem", id: "sofa", set: { width: 2400 } },
    { op: "addItem", item: { id: "desk", roomId: "bed2", type: "DESK", name: "Study desk", x: 2600, y: 4750, width: 1200, depth: 550, height: 750, rotation: 0, status: "PROPOSED", finish: null } },
    { op: "setStyle", style: { name: "Calm modern", notes: "Light oak, warm white" } },
  ]);
  assert.deepEqual(problems, []);
  assert.equal(data.items.find((i) => i.id === "sofa")!.width, 2400);
  assert.equal(data.items.length, d.items.length + 1);
  assert.equal(data.style?.name, "Calm modern");
  assert.deepEqual(data.rooms, d.rooms);
  assert.equal(d.items.find((i) => i.id === "sofa")!.width, 2200, "the original is untouched");
  assert.deepEqual(checkDesign(data).errors, []);
});

test("removing a room removes its doors and items; unknown ids are problems", () => {
  const { data, problems } = applyDesignPatch(twoBhk(), [{ op: "removeRoom", id: "master" }, { op: "removeItem", id: "ghost" }]);
  assert.equal(data.items.some((i) => i.roomId === "master"), false);
  assert.equal(data.openings.some((o) => o.roomId === "master"), false);
  assert.deepEqual(codes(problems), ["unknown-id"]);
});

test("an update cannot change an id", () => {
  const { data } = applyDesignPatch(twoBhk(), [{ op: "updateItem", id: "sofa", set: { id: "other" } as Partial<DesignItem> }]);
  assert.ok(data.items.some((i) => i.id === "sofa"));
});

test("patches and designs have size limits", () => {
  const ops = Array.from({ length: DESIGN_LIMITS.patchOps + 1 }, () => ({ op: "setStyle" as const, style: null }));
  assert.deepEqual(codes(applyDesignPatch(twoBhk(), ops).problems), ["patch-too-large"]);
  const big: DesignData = { rooms: [], openings: [], items: [], style: null };
  for (let i = 0; i <= DESIGN_LIMITS.rooms; i++) big.rooms.push({ id: `r${i}`, name: `R${i}`, type: "OTHER", x: i * 1000, y: 0, width: 1000, depth: 1000, ceilingHeight: null, measurement: "MANUAL" });
  assert.ok(codes(checkDesign(big).errors).includes("too-many-rooms"));
});

test("design names", () => {
  assert.equal(designTitleProblem("My flat"), null);
  assert.ok(designTitleProblem("  "));
  assert.ok(designTitleProblem("x".repeat(DESIGN_LIMITS.titleChars + 1)));
});
