import { test } from "node:test";
import assert from "node:assert/strict";
import { footprint, templateById, type DesignData } from "@pi/domain/design";
import { homeWalls, standIn, WALL_MM, wallRect } from "../src/walls.ts";

const T = WALL_MM.outer;
const box = (id: string, x: number, y: number, width: number, depth: number, ceilingHeight: number | null = 3000) => ({ id, name: id, type: "OTHER" as const, x, y, width, depth, ceilingHeight, measurement: "MANUAL" as const });
const home = (rooms: DesignData["rooms"], openings: DesignData["openings"] = []): DesignData => ({ rooms, openings, items: [], style: null });
const area = (ps: ReturnType<typeof homeWalls>["walls"]) => ps.reduce((s, p) => s + (p.to - p.from) * (p.y1 - p.y0), 0);

test("one room: four outer walls that meet at the corners and stay outside the room", () => {
  const { walls } = homeWalls(home([box("a", 0, 0, 4000, 3000)]));
  assert.equal(walls.length, 4);
  for (const w of walls) {
    const r = wallRect(w);
    assert.ok(r.x + r.w <= 0 || r.x >= 4000 || r.y + r.h <= 0 || r.y >= 3000);
    assert.equal(w.to - w.from, (w.across === "x" ? 4000 : 3000) + 2 * T);
  }
});

test("a wall two rooms share is one inner wall", () => {
  const { walls } = homeWalls(home([box("a", 0, 0, 4000, 3000), box("b", 4000, 0, 2000, 3000)]));
  const inner = walls.filter((w) => w.side === 0);
  assert.deepEqual(inner.map((w) => [w.across, w.at, w.from, w.to]), [["y", 4000, 0, 3000]]);
  // The top wall runs over both rooms in one piece.
  assert.deepEqual(walls.filter((w) => w.across === "x" && w.at === 0).map((w) => [w.from, w.to]), [[-T, 6000 + T]]);
});

test("where a wall is shared only in part, the rest is an outer wall", () => {
  const { walls } = homeWalls(home([box("a", 0, 0, 4000, 3000), box("b", 4000, 1000, 2000, 3000)]));
  const line = walls.filter((w) => w.across === "y" && w.at === 4000).sort((a, b) => a.from - b.from);
  assert.deepEqual(line.map((w) => w.side), [1, 0, -1]);
  // Nothing is drawn inside a room.
  for (const w of walls.filter((x) => x.side)) for (const r of [[0, 0, 4000, 3000], [4000, 1000, 2000, 3000]] as const) {
    const q = wallRect(w);
    assert.ok(!(q.x < r[0] + r[2] && r[0] < q.x + q.w && q.y < r[1] + r[3] && r[1] < q.y + q.h), JSON.stringify([w, r]));
  }
});

test("doors reach the floor, windows have a sill; the holes are exactly as wide as on the plan", () => {
  const plain = home([box("a", 0, 0, 4000, 3000)]);
  const cut = homeWalls({ ...plain, openings: [{ id: "d", roomId: "a", kind: "DOOR", wall: "N", offset: 500, width: 900 }, { id: "w", roomId: "a", kind: "WINDOW", wall: "E", offset: 1000, width: 1200 }] });
  const by = Object.fromEntries(cut.openings.map((o) => [o.id, o]));
  assert.deepEqual([by.d!.from, by.d!.to, by.d!.y0, by.d!.y1, by.d!.side], [500, 1400, 0, 2100, -1]);
  assert.deepEqual([by.w!.from, by.w!.to, by.w!.y0, by.w!.y1, by.w!.side], [1000, 2200, 900, 2100, 1]);
  assert.equal(area(homeWalls(plain).walls) - area(cut.walls), 900 * 2100 + 1200 * 1200);
});

test("a door between two rooms cuts their one wall once, whichever room it belongs to", () => {
  const rooms = [box("a", 0, 0, 4000, 3000), box("b", 4000, 0, 2000, 3000)];
  for (const o of [{ roomId: "a", wall: "E" as const }, { roomId: "b", wall: "W" as const }]) {
    const { openings, walls } = homeWalls(home(rooms, [{ id: "d", kind: "DOOR", offset: 200, width: 900, ...o }]));
    assert.deepEqual(openings.map((x) => [x.from, x.to, x.side]), [[200, 1100, 0]]);
    assert.equal(walls.filter((w) => w.side === 0 && w.y0 === 0).length, 2);
  }
});

test("unmeasured heights use a usual ceiling; a low ceiling lowers the door head", () => {
  assert.ok(homeWalls(home([box("a", 0, 0, 4000, 3000, null)])).walls.every((w) => w.y1 === 2900));
  const low = homeWalls(home([box("a", 0, 0, 4000, 3000, 2000)], [{ id: "d", roomId: "a", kind: "DOOR", wall: "N", offset: 0, width: 900 }]));
  assert.equal(low.openings[0]!.y1, 2000);
});

test("in every template, every opening is drawn and you stand in the room, not in the furniture", () => {
  for (const id of ["room", "1bhk", "2bhk"]) {
    const d = templateById(id)!.data;
    assert.equal(homeWalls(d).openings.length, d.openings.length);
    for (const r of d.rooms) {
      const s = standIn(d, r);
      assert.ok(s.x > r.x && s.x < r.x + r.width && s.y > r.y && s.y < r.y + r.depth);
      for (const i of d.items) { const f = footprint(i); assert.ok(!(s.x > f.x && s.x < f.x + f.w && s.y > f.y && s.y < f.y + f.h), `${id} ${r.name}: ${i.name}`); }
    }
  }
});

test("a balcony is open to the outside, and still closed off from the room behind it", () => {
  const { walls } = homeWalls(home([box("a", 0, 0, 4000, 3000), { ...box("b", 0, 3000, 4000, 1200), type: "BALCONY" as const }]));
  assert.equal(walls.find((w) => w.across === "x" && w.at === 4200)!.y1, 1050);
  assert.equal(walls.find((w) => w.side === 0)!.y1, 3000);
});

test("in a kitchen with something in every corner you stand on open floor, not in a cabinet", () => {
  const d = structuredClone(templateById("2bhk")!.data), k = d.rooms.find((r) => r.type === "KITCHEN")!;
  d.items = d.items.filter((i) => i.roomId !== k.id);
  const put = (id: string, x: number, y: number, width: number, depth: number) => d.items.push({ id, roomId: k.id, type: "KITCHEN_COUNTER", name: id, x, y, width, depth, height: 860, rotation: 0, status: "PROPOSED", finish: null });
  put("a", 0, 0, k.width, 600); put("b", 0, k.depth - 600, 600, 600); put("c", k.width - 600, k.depth - 600, 600, 600);
  const s = standIn(d, k);
  for (const i of d.items.filter((x) => x.roomId === k.id)) { const f = footprint(i); assert.ok(s.x < f.x - 150 || s.x > f.x + f.w + 150 || s.y < f.y - 150 || s.y > f.y + f.h + 150, `standing in ${i.id}`); }
  assert.ok(s.x > k.x && s.x < k.x + k.width && s.y > k.y && s.y < k.y + k.depth);
});
