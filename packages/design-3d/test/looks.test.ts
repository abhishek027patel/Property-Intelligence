import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, openingLine, templateById, type DesignData } from "@pi/domain/design";
import { readDesignRequest } from "@pi/domain/design-requests";
import { FINISH_IDS, FINISHES, fullFinish } from "@pi/domain/design-surfaces";
import { corner, lampColour, lightAt } from "../src/glow.ts";
import { drawFinish, drawTexture, hasPattern } from "../src/patterns.ts";
import { homeScene, type Sheet } from "../src/scene.ts";

const plan = () => structuredClone(templateById("2bhk")!.data);
const say = (d: DesignData, ...texts: string[]) => texts.reduce((x, t) => applyDesignPatch(x, readDesignRequest(x, t).ops).data, d);
const area = (ss: Sheet[]) => ss.reduce((s, x) => s + x.w * x.h, 0);

test("every pattern repeats without a seam, keeps its colours, and is the same each time", () => {
  for (const id of FINISH_IDS) {
    const f = fullFinish({ finishId: id }), n = 128, p = drawFinish(f, n);
    assert.deepEqual(drawFinish(f, n).colour, p.colour, id);
    assert.ok(p.width > 0.2 && p.depth > 0.2, id);
    if (!hasPattern(f)) continue;
    // The step over the edge is like the steps inside the picture.
    const at = (x: number, y: number) => p.colour[(y * n + x) * 4 + 1]!;
    const step = (g: (i: number) => [number, number]) => { let s = 0; for (let i = 0; i < n; i++) { const [a, b] = g(i); s += Math.abs(a - b); } return s / n; };
    const inside = (dx: boolean) => { let s = 0; for (let k = 1; k < n - 1; k++) s = Math.max(s, step((i) => (dx ? [at(k, i), at(k + 1, i)] : [at(i, k), at(i, k + 1)]))); return s; };
    assert.ok(step((i) => [at(n - 1, i), at(0, i)]) <= inside(true) + 1, `${id} left to right`);
    assert.ok(step((i) => [at(i, n - 1), at(i, 0)]) <= inside(false) + 1, `${id} top to bottom`);
  }
  assert.equal(drawTexture("wood", 32).colour.length, 32 * 32 * 4);
});

test("the picture follows the design: colour, size of a tile, grout", () => {
  const mean = (c: Uint8Array) => { let s = 0; for (let i = 0; i < c.length; i += 4) s += c[i]!; return s / (c.length / 4); };
  const white = drawFinish(fullFinish({ finishId: "tile-square", colours: ["#FFFFFF"] }), 64), black = drawFinish(fullFinish({ finishId: "tile-square", colours: ["#000000"] }), 64);
  assert.ok(mean(white.colour) > mean(black.colour) + 150);
  assert.equal(drawFinish(fullFinish({ finishId: "tile-square", sizeMm: 300 }), 16).width, 1.2);
  assert.equal(drawFinish(fullFinish({ finishId: "tile-square", sizeMm: 600 }), 16).width, 2.4);
});

test("floors and walls are covered exactly: the room's size, less its doors and windows", () => {
  const d = plan(), s = homeScene(d);
  for (const r of d.rooms) {
    const mine = s.sheets.filter((x) => x.roomId === r.id), holes = d.openings.flatMap((o) => { const home = d.rooms.find((x) => x.id === o.roomId)!, l = openingLine(o, home); return ["N", "S", "W", "E"].flatMap((w) => { const at = w === "N" ? r.y : w === "S" ? r.y + r.depth : w === "W" ? r.x : r.x + r.width, flat = w === "N" || w === "S", [from, to] = flat ? [r.x, r.x + r.width] : [r.y, r.y + r.depth]; return (l.across === "x") === flat && Math.abs(l.at - at) < 1 && Math.min(l.to, to) - Math.max(l.from, from) > 1 ? [(Math.min(l.to, to) - Math.max(l.from, from)) * (o.kind !== "WINDOW" ? 2100 : home.type === "BATHROOM" ? 800 : 1200)] : []; }); });
    assert.ok(Math.abs(area(mine.filter((x) => x.part === "floor")) - (r.width * r.depth) / 1e6) < 1e-6);
    assert.ok(Math.abs(area(mine.filter((x) => x.part === "walls")) - (2 * (r.width + r.depth) * 2900 - holes.reduce((a, b) => a + b, 0)) / 1e6) < 0.01, r.name);
    // Each faces into its own room.
    const box = s.boxes[r.id]!;
    for (const x of mine.filter((q) => q.part === "walls")) { const p = [0, 2].map((k) => x.at[k]! + (x.u[k]! * x.w) / 2 + x.n[k]! * 0.1) as [number, number]; assert.ok(p[0] > box.x && p[0] < box.x + box.w && p[1] > box.z && p[1] < box.z + box.d, r.name); }
  }
});

test("a finish asked for in one room shows there and nowhere else", () => {
  const s = homeScene(say(plan(), "white metro tiles on the walls of the master bath", "walnut floor in bedroom 2"));
  assert.deepEqual([...new Set(s.sheets.filter((x) => x.part === "walls" && x.finish.finishId === "tile-metro").map((x) => x.roomId))], ["bath1"]);
  assert.deepEqual([...new Set(s.sheets.filter((x) => x.finish.colours[0] === "#7A5239").map((x) => `${x.roomId} ${x.part}`))], ["bed2 floor"]);
});

test("light: brighter near the lamp, none behind a surface, never through a wall, warm is warmer", () => {
  const d = say(plan(), "add 1 pendant in the kitchen"), s = homeScene(d), g = s.glow.kitchen!, [a] = g.sources, up: [number, number, number] = [0, 1, 0];
  const under = lightAt([a!.at[0], 0, a!.at[2]], up, g)[0], aside = lightAt([a!.at[0] + 1.5, 0, a!.at[2]], up, g)[0];
  assert.ok(under > aside && aside > g.around[0]);
  assert.equal(lightAt([a!.at[0], 0, a!.at[2]], [0, -1, 0], g)[0], g.around[0], "facing away gets only bounced light");
  assert.deepEqual(homeScene(plan()).glow.bed2, s.glow.bed2, "the room next door is as it was");
  const [warm, cool] = [2700, 6000].map((k) => lampColour(k));
  assert.ok(warm![0] > warm![2] && cool![2] > warm![2]);
  assert.ok(corner(0) < corner(0.5) && corner(5) > 0.99);
  // A strip added up exactly is the same as many small lamps in a row.
  const strip = homeScene(say(plan(), "add cove lighting in bedroom 2")).glow.bed2!, q: [number, number, number] = [strip.sources[0]!.at[0] + 1.3, 1.4, strip.sources[0]!.at[2] + 1.1], n = 4000;
  const dots = strip.sources.flatMap((l) => Array.from({ length: n / 4 }, (_, i) => { const t = (i + 0.5) / (n / 4), L = Math.hypot(l.to![0] - l.at[0], l.to![2] - l.at[2]); return { at: [l.at[0] + (l.to![0] - l.at[0]) * t, l.at[1], l.at[2] + (l.to![2] - l.at[2]) * t] as [number, number, number], colour: l.colour, power: (l.power * L) / (n / 4), down: 0 }; }));
  const exact = lightAt(q, up, strip)[1], many = lightAt(q, up, { ...strip, sources: dots })[1];
  assert.ok(Math.abs(exact - many) / many < 0.03, `${exact} ${many}`);
});

test("lamps are drawn where the design has them; the evening sun is in the west when north is known", () => {
  const d = say(plan(), "add a floor lamp by the sofa", "add downlights in the kitchen"), s = homeScene(d);
  for (const l of d.lights!) assert.ok(s.fixtures.some((b) => Math.abs(b.x - l.x / 1000) < 1e-6 && Math.abs(b.z - l.y / 1000) < 1e-6), l.id);
  assert.ok(s.fixtures.every((b) => b.y - b.h / 2 >= -1e-6 && b.y + b.h / 2 <= 2.9 + 1e-6));
  assert.deepEqual([homeScene(plan()).west, homeScene({ ...plan(), north: "E" }).west, homeScene({ ...plan(), north: "N" }).west], ["W", "N", "W"]);
  assert.ok(Object.values(FINISHES).every((f) => f.sizeMm > 0));
});
