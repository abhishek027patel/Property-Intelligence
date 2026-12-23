import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, templateById, type DesignData } from "../src/design.ts";
import { ideasFor } from "../src/design-ideas.ts";
import { designFromInspection } from "../src/design-report.ts";
import { readDesignRequest } from "../src/design-requests.ts";

/** Tries every idea offered, one after another, and says which were offered. Each must change the design and leave nothing unsaid. */
function tryAll(start: DesignData, selectedId: string | null, in3d: boolean): string[] {
  let d = start;
  const used: string[] = [];
  for (let next = ideasFor({ data: d, selectedId }, { in3d, most: 50 })[0]; next && used.length < 40; next = ideasFor({ data: d, selectedId }, { in3d, used, most: 50 })[0]) {
    const r = readDesignRequest(d, next, { selectedId });
    assert.ok(r.ops.length > 0 && !r.notUnderstood.length, `${next}: ${r.notes.join(" ")} ${r.notUnderstood.join(" ")}`);
    d = applyDesignPatch(d, r.ops).data;
    used.push(next);
  }
  return used;
}

test("every idea offered works, on every template, with anything selected", () => {
  const seen = new Set<string>();
  for (const id of ["blank", "room", "1bhk", "2bhk"]) {
    const d = templateById(id)!.data;
    for (const s of [null, ...d.items.map((i) => i.id)]) for (const t of tryAll(structuredClone(d), s, true)) seen.add(t);
  }
  for (const t of ["Make it sliding", "Add a loft", "Make the kitchen L-shaped", "White marble floor in the living room", "Warm lights in every room", "Make the sofa bigger"]) assert.ok(seen.has(t), t);
});

test("an inspected home is offered ways to join its rooms, and they work", () => {
  const rooms = ([["Living and dining", 6.4, 4.2], ["Kitchen", 3.2, 2.7], ["Primary bedroom", 4.3, 3.7], ["Bedroom 2", 3.7, 3.4], ["Primary bathroom", 2.5, 1.7], ["Bathroom", 2.3, 1.6]] as const).map(([room, l, w], i) => ({ id: `R-${i}`, room, lengthM: String(l), widthM: String(w), heightM: "2.9" }));
  const used = tryAll(designFromInspection(rooms)!, null, false);
  assert.ok(used.includes("The kitchen is to the right of the living room") && used.some((t) => t.startsWith("Add a door")), used.join(" | "));
});

test("ideas already used are not offered again, and there are at most four", () => {
  const data = templateById("2bhk")!.data, first = ideasFor({ data });
  assert.ok(first.length > 0 && first.length <= 4);
  assert.ok(!ideasFor({ data }, { used: first }).some((t) => first.includes(t)));
});
