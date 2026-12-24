import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, checkDesign, templateById } from "../src/design.ts";
import { readRenderAsk, tidyView } from "../src/design-renders.ts";
import { readDesignBrief, readDesignRequest } from "../src/design-requests.ts";
import { STORY, STORY_PICTURES, STORY_PLAN } from "../src/design-story.ts";

/** "Added a rug (2,000 mm wide) in Living and dining." and "Added a rug (2,000 mm wide), an armchair …" say the same. */
const facts = (t: string) => t.replace(/ in Living and dining\./g, ".").split(/Added |, (?=an? )| and (?=an? )|(?<=\.) /).map((x) => x.replace(/\.$/, "").trim()).filter(Boolean).sort();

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
  for (const p of STORY_PICTURES) assert.ok(tidyView(data, p.view), p.name);
});

test("in the starting plans the sofa faces the TV and beds stand with their head to a wall", () => {
  for (const id of ["1bhk", "2bhk"]) {
    const d = templateById(id)!.data, tv = d.items.find((i) => i.type === "TV_UNIT")!, sofa = d.items.find((i) => i.type === "SOFA")!;
    assert.deepEqual([tv.rotation, sofa.rotation, sofa.y > tv.y], [0, 180, true]);
    for (const bed of d.items.filter((i) => i.type.startsWith("BED_"))) { const r = d.rooms.find((x) => x.id === bed.roomId)!; assert.ok(bed.rotation === 270 && bed.x - r.x < 100, bed.id); }
  }
});
