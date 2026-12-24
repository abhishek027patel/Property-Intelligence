import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, checkDesign, templateById } from "../src/design.ts";
import { readRenderAsk, tidyView } from "../src/design-renders.ts";
import { readDesignBrief, readDesignRequest } from "../src/design-requests.ts";
import { STORY, STORY_PICTURES, STORY_PLAN } from "../src/design-story.ts";

/** "Added a rug (2,000 mm wide) in Living and dining." and "Added a rug (2,000 mm wide), an armchair …" say the same. */
const facts = (t: string) => t.replace(/ in (?:Living and dining|Kitchen|Master bedroom|Master bath)\./g, ".").split(/Added |, (?=an? |\d)| and (?=an? |\d)|(?<=\.) /).map((x) => x.replace(/\.$/, "").trim()).filter(Boolean).sort();

test("the start page shows the answers the Studio really gives, and every message is understood completely", () => {
  const brief = readDesignBrief(STORY[0]!.message, (id) => templateById(id)!.data);
  assert.deepEqual([brief.templateId, brief.result.notUnderstood, brief.result.done.join(" ")], [STORY_PLAN, [], STORY[0]!.reply]);
  let data = applyDesignPatch(templateById(STORY_PLAN)!.data, brief.result.ops).data;
  assert.ok(readRenderAsk(data, STORY[1]!.message));
  for (const step of STORY.slice(2)) {
    const r = readDesignRequest(data, step.message);
    assert.deepEqual(r.notUnderstood, []);
    assert.deepEqual(facts(r.done.join(" ")), facts(step.reply));
    data = applyDesignPatch(data, r.ops).data;
    assert.deepEqual(checkDesign(data).errors, []);
  }
  for (const p of STORY_PICTURES) {
    assert.ok(tidyView(data, p.view), p.name);
    for (const id of p.near) assert.ok(data.items.some((i) => i.id === id && i.roomId === p.view.roomId), `${p.name}: ${id}`);
  }
});

test("in the starting plans the sofa faces the TV and beds stand with their head to a wall", () => {
  for (const id of ["1bhk", "2bhk"]) {
    const d = templateById(id)!.data, tv = d.items.find((i) => i.type === "TV_UNIT")!, sofa = d.items.find((i) => i.type === "SOFA")!;
    assert.deepEqual([tv.rotation, sofa.rotation, sofa.y > tv.y], [0, 180, true]);
    for (const bed of d.items.filter((i) => i.type.startsWith("BED_"))) { const r = d.rooms.find((x) => x.id === bed.roomId)!; assert.ok(bed.rotation === 270 && bed.x - r.x < 100, bed.id); }
  }
});

test("pieces go where they belong: chairs around the table, bedside tables on both sides of the bed, the rug and the coffee table before the sofa", () => {
  const plan = templateById("2bhk")!.data, said = (t: string) => { const r = readDesignRequest(plan, t); assert.deepEqual([r.notUnderstood, r.notes], [[], []], t); return applyDesignPatch(plan, r.ops).data; };
  for (const words of ["Add 4 chairs at the dining table", "Add four chairs around the dining table", "Put 4 chairs near our dining table"]) {
    const d = said(words), chairs = d.items.filter((i) => i.type === "CHAIR"), table = d.items.find((i) => i.type === "DINING_TABLE")!;
    assert.equal(d.items.filter((i) => i.type === "DINING_TABLE").length, 1);
    assert.deepEqual(chairs.map((c) => c.rotation).sort(), [0, 0, 180, 180]);
    for (const c of chairs) assert.ok(c.x >= table.x && c.x + c.width <= table.x + table.width && Math.min(Math.abs(c.y + c.depth - table.y), Math.abs(c.y - table.y - table.depth)) <= 20);
  }
  const bed = plan.items.find((i) => i.id === "mbed")!, tables = said("Add two bedside tables in the master bedroom").items.filter((i) => i.type === "NIGHTSTAND");
  assert.deepEqual(tables.map((t) => [t.x, t.rotation]), [[bed.x, bed.rotation], [bed.x, bed.rotation]]);
  assert.ok(tables.some((t) => t.y > bed.y) && tables.some((t) => t.y < bed.y));
  assert.equal(said("Add a bedside table next to the queen bed").items.at(-1)!.roomId, "bed2");
  const sofa = plan.items.find((i) => i.type === "SOFA")!, front = said("Add a rug and a coffee table in front of the sofa").items.slice(-2);
  assert.deepEqual(front.map((i) => i.type), ["RUG", "COFFEE_TABLE"]);
  for (const i of front) assert.equal(i.x + i.width / 2, sofa.x + sofa.width / 2);
  assert.ok(front[1]!.y + front[1]!.depth < sofa.y);
  // Nothing else to put it with: the second piece is still a piece of its own.
  assert.equal(said("Add a plant and a bookshelf in the living room").items.length, plan.items.length + 2);
});

test("a toilet and a basin keep space in front of them", () => {
  const d = applyDesignPatch(templateById("2bhk")!.data, readDesignRequest(templateById("2bhk")!.data, "Add a toilet, a basin and a shower in the master bath").ops).data;
  assert.deepEqual(checkDesign(d).warnings.filter((w) => w.code === "front-clearance"), []);
});
