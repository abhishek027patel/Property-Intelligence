import { test } from "node:test";
import assert from "node:assert/strict";
import { footprint, ITEM_TYPE_KEYS, ITEM_TYPES, ROTATIONS, templateById, type DesignData, type DesignItem, type Rotation } from "@pi/domain/design";
import { hasHome, homeScene, type Block, type SceneItem } from "../src/scene.ts";
import { furnitureOf } from "../src/furniture.ts";
import { paletteFor } from "@pi/domain/design-requests";

const room = { id: "r", name: "Room", type: "OTHER" as const, x: 0, y: 0, width: 9000, depth: 9000, ceilingHeight: 2900, measurement: "MANUAL" as const };
const item = (type: DesignItem["type"], rotation: Rotation = 0): DesignItem => ({ id: "i", roomId: "r", type, name: "Item", x: 3000, y: 2000, width: ITEM_TYPES[type].width, depth: ITEM_TYPES[type].depth, height: ITEM_TYPES[type].height, rotation, status: "PROPOSED", finish: null });
const design = (items: DesignItem[]): DesignData => ({ rooms: [room], openings: [], items, style: null });
/** A block's corners on the floor after the item is turned. */
function spread(i: SceneItem, blocks: Block[]) {
  const pts = blocks.flatMap((b) => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => { const x = b.x + (sx * b.w) / 2, z = b.z + (sz * b.d) / 2, c = Math.cos(i.turn), s = Math.sin(i.turn); return [i.x + x * c + z * s, i.z - x * s + z * c] as const; })));
  return { x0: Math.min(...pts.map((q) => q[0])), x1: Math.max(...pts.map((q) => q[0])), z0: Math.min(...pts.map((q) => q[1])), z1: Math.max(...pts.map((q) => q[1])) };
}
const near = (a: number, b: number, why: string, by = 0.002) => assert.ok(Math.abs(a - b) <= by, `${why}: ${a} is not ${b}`);

test("every kind of item fills its own size exactly, and never goes past it", () => {
  for (const type of ITEM_TYPE_KEYS) {
    const i = item(type), d = design([i]);
    for (const open of [false, true]) {
      const { body } = furnitureOf(d, i, paletteFor(null), { wood: null, cloth: null }, open);
      const low = (k: "x" | "y" | "z", s: "w" | "h" | "d") => Math.min(...body.map((b) => b[k] - b[s] / 2)), high = (k: "x" | "y" | "z", s: "w" | "h" | "d") => Math.max(...body.map((b) => b[k] + b[s] / 2));
      const by = type === "RUG" ? 1.1 : 0.6;
      near(low("x", "w"), -i.width / 2, `${type} left`, by); near(high("x", "w"), i.width / 2, `${type} right`, by);
      near(low("z", "d"), -i.depth / 2, `${type} back`, by); near(high("z", "d"), i.depth / 2, `${type} front`, by);
      near(low("y", "h"), 0, `${type} floor`, by); near(high("y", "h"), i.height, `${type} top`, by);
    }
  }
});

test("in all four turns an item stands exactly where the plan has it, and its front faces the same way", () => {
  // Where the front looks on the plan for each turn: down, left, up, right.
  const facing: Record<Rotation, [number, number]> = { 0: [0, 1], 90: [-1, 0], 180: [0, -1], 270: [1, 0] };
  for (const rotation of ROTATIONS) {
    const i = item("SOFA", rotation), s = homeScene(design([i])).items[0]!, f = footprint(i), q = spread(s, s.blocks);
    near(q.x0, f.x / 1000, "left"); near(q.x1, (f.x + f.w) / 1000, "right"); near(q.z0, f.y / 1000, "top"); near(q.z1, (f.y + f.h) / 1000, "bottom");
    near(Math.sin(s.turn), facing[rotation][0], "front x"); near(Math.cos(s.turn), facing[rotation][1], "front z");
  }
});

test("the templates: everything on the plan is in 3D, nothing else, and nothing is below the floor or above the ceiling", () => {
  for (const id of ["room", "1bhk", "2bhk"]) {
    const d = templateById(id)!.data, s = homeScene(d);
    assert.deepEqual(s.items.map((i) => i.id), d.items.map((i) => i.id));
    assert.deepEqual(s.rooms.map((r) => r.id), d.rooms.map((r) => r.id));
    for (const i of s.items) for (const b of i.blocks) assert.ok(b.y - b.h / 2 >= -0.001 && b.y + b.h / 2 <= 2.9, `${id} ${i.name}`);
    for (const r of s.rooms) assert.ok(r.stand.y > 1.2 && r.stand.y < 1.8);
  }
});

test("a change to one item redraws only that item", () => {
  const d = templateById("2bhk")!.data, a = homeScene(d);
  const sofa = d.items.find((i) => i.type === "SOFA")!, b = homeScene({ ...d, items: d.items.map((i) => (i === sofa ? { ...i, width: i.width - 200 } : i)) });
  assert.deepEqual(b.items.filter((i, n) => i.key !== a.items[n]!.key).map((i) => i.id), [sofa.id]);
});

test("a wardrobe opens to show the inside it has on the plan", () => {
  const d = design([{ ...item("WARDROBE"), width: 1800, fit: { modules: [{ type: "SHELVES", width: 900 }, { type: "LONG", width: 900 }], front: "HINGED", above: true } }]);
  const shut = homeScene(d).items[0]!, open = homeScene(d, "i").items[0]!;
  assert.notEqual(shut.key, open.key);
  assert.ok(open.blocks.some((b) => b.surface === "fabric") && !shut.blocks.some((b) => b.surface === "fabric"));
  // The loft stands on the wardrobe, up to its own height.
  near(Math.max(...shut.blocks.map((b) => b.y + b.h / 2)), 2.7, "loft");
});

test("rooms that are not joined up are not shown as a home", () => {
  assert.equal(hasHome({ ...design([]), layout: "SIDE_BY_SIDE" }), false);
  assert.equal(hasHome({ ...design([]), layout: "BY_OWNER" }), true);
  assert.equal(hasHome({ ...design([]), rooms: [] }), false);
});
