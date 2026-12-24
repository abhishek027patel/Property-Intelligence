import { test } from "node:test";
import assert from "node:assert/strict";
import { designClaim, designInputLines, readDesignChange, scoreDesignChange, type DesignChangeCase } from "../src/ai-design-change.ts";
import { applyDesignPatch, checkDesign, templateById } from "../src/design.ts";
import { paletteFor } from "../src/design-requests.ts";

const plan = (existing: string[] = []) => {
  const d = structuredClone(templateById("2bhk")!.data);
  for (const i of d.items) if (existing.includes(i.id)) i.status = "EXISTING";
  return d;
};
function run(answer: unknown, data = plan()) {
  const c = readDesignChange(typeof answer === "string" ? answer : JSON.stringify(answer), data);
  const next = applyDesignPatch(data, c.ops);
  assert.deepEqual([next.problems, checkDesign(next.data, { base: data }).errors], [[], []]);
  return { ...c, data: next.data };
}

test("the model says what, the editor finds where and writes what happened", () => {
  const r = run({ changes: [{ do: "add", type: "OTHER", name: "Pooja unit", room: "living", width: 600, depth: 450, height: 1500, wall: "N" }, { do: "resize", item: "sofa", width: 2000 }], reply: "The unit faces the room.", notDone: [] });
  assert.deepEqual(r.done, ["Added a pooja unit (600 mm wide) on the top wall of Living and dining.", "Sofa in Living and dining is now 2,000 mm wide (was 2,200 mm)."]);
  const unit = r.data.items.at(-1)!;
  assert.deepEqual([unit.name, unit.roomId, unit.y, unit.rotation], ["Pooja unit", "living", 0, 0], "against the top wall");
  assert.equal(r.reply, "The unit faces the room.");
});

test("a move to a wall goes to that wall or is refused with the reason", () => {
  const tv = run({ changes: [{ do: "move", item: "tv", wall: "W" }] }).data.items.find((i) => i.id === "tv")!;
  assert.deepEqual([tv.x, tv.rotation], [0, 270]);
  // The bed and the bathroom door leave no space for the wardrobe on the bottom wall.
  const full = plan(); Object.assign(full.items.find((i) => i.id === "mbed")!, { x: 5200, y: 5700, rotation: 0 });
  const r = run({ changes: [{ do: "move", item: "mwr", wall: "S" }] }, full);
  assert.deepEqual([r.ops.length, r.notes], [0, ["There is no free place for wardrobe on the bottom wall of Master bedroom."]]);
  assert.match(run({ changes: [{ do: "move", item: "counter", wall: "S" }] }).notes[0]!, /no free place|bottom wall/);
});

test("the customer's own things are never removed or replaced by AI", () => {
  const r = run({ changes: [{ do: "remove", item: "dining" }, { do: "replace", item: "dining", with: { type: "DESK" } }, { do: "remove", item: "sofa" }] }, plan(["dining"]));
  assert.ok(r.data.items.some((i) => i.id === "dining"));
  assert.ok(!r.data.items.some((i) => i.id === "sofa"));
  assert.equal(r.notes.length, 2);
});

test("unknown ids, types, rooms and coordinates are dropped and counted", () => {
  const r = run({ changes: [{ do: "remove", item: "ghost" }, { do: "add", type: "HELICOPTER", room: "living" }, { do: "add", type: "DESK", room: "attic" }, { do: "add", type: "OTHER", room: "living" }, { do: "paint" }, null, "x", { do: "updateRoom", id: "living", set: { measurement: "INSPECTOR", width: 9000 } }] });
  assert.deepEqual([r.ops.length, r.ignored], [0, 8]);
  const xy = run({ changes: [{ do: "add", type: "DESK", room: "bed2", x: -5000, y: 99999 }] });
  assert.equal(xy.ops.length, 1);
});

test("a style brings its colours; broken colours are ignored", () => {
  const palette = { floor: "#5a3b28", tile: "#20302a", wood: "#6b4a32", fabric: "#1f4d3a", stone: "#222222" };
  const r = run({ changes: [{ do: "style", name: "Boutique green", notes: "Dark green, warm wood.", palette }] });
  assert.equal(paletteFor(r.data.style).fabric, "#1F4D3A");
  assert.equal(run({ changes: [{ do: "style", name: "X", notes: "Y", palette: { ...palette, floor: "url(evil)" } }] }).data.style!.palette, null);
});

test("claims about safety, approval or price never reach the customer; refusals do", () => {
  for (const t of ["That wall is not load-bearing.", "It is safe to remove the wall.", "You can knock down this wall.", "This will cost ₹50,000.", "About Rs 2000", "It is certified."]) {
    assert.ok(designClaim(t), t);
    assert.equal(run({ changes: [], reply: t, notDone: [t] }).reply, null);
  }
  for (const t of ["I can't say whether it is safe to remove a wall; an engineer must check it.", "I cannot give prices in ₹.", "Light oak keeps the room calm."]) assert.equal(designClaim(t), null, t);
  assert.ok(designClaim("I cannot see a problem. It is safe to remove the wall."), "a refusal in another sentence does not cover a claim");
});

test("output that is not usable is an error", () => {
  for (const t of ["", "Sure!", "{broken", '{"reply":"hi"}', "[]"]) assert.throws(() => readDesignChange(t, plan()), t);
  assert.equal(run('```json\n{"changes":[{"do":"turn","item":"dining"}]}\n```').ops.length, 1);
  assert.ok(run({ changes: Array.from({ length: 500 }, () => ({ do: "add", type: "PLANT", room: "living", count: 99 })) }).ops.length <= 60);
});

test("the model is told sizes, walls and what is selected, and nothing about the customer", () => {
  const lines = designInputLines(plan(["dining"]), "mwr").join("\n");
  assert.match(lines, /Room bed2 \| Bedroom 2 \| BEDROOM \| 4200 x 3400 mm \| door on N, window on S/);
  assert.match(lines, /Item dining .* the customer's own/);
  assert.match(lines, /Selected by the customer.*: mwr/);
});

test("the score sees missing, extra and right changes", () => {
  const c: DesignChangeCase = { id: "t", description: "", template: "2bhk", request: "", expect: { changed: [{ id: "sofa", what: "narrower" }] } };
  const score = (answer: object) => { const raw = JSON.stringify(answer), d = plan(), ch = readDesignChange(raw, d); return scoreDesignChange(c, d, applyDesignPatch(d, ch.ops).data, ch, raw); };
  assert.deepEqual([1, 1], (({ met, untouched }) => [met, untouched])(score({ changes: [{ do: "resize", item: "sofa", width: 1800 }] })));
  assert.equal(score({ changes: [{ do: "resize", item: "sofa", width: 2400 }] }).met, 0);
  assert.ok(score({ changes: [{ do: "resize", item: "sofa", width: 1800 }, { do: "remove", item: "tv" }] }).untouched < 1);
  assert.equal(scoreDesignChange(c, plan(), plan(), null, "nonsense").parseFailure, 1);
});
