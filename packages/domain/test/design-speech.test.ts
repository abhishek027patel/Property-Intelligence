import assert from "node:assert/strict";
import { test } from "node:test";
import { applyDesignPatch, templateById } from "../src/design.ts";
import { readDesignRequest } from "../src/design-requests.ts";
import { joinHeard, tidySpoken, withSpoken } from "../src/design-speech.ts";

test("phones that repeat what was said do not make the message longer", () => {
  assert.equal(joinHeard(["make the", "make the sofa", "make the sofa green"]), "make the sofa green");
  assert.equal(joinHeard(["add a rug", " and a plant "]), "add a rug and a plant");
  assert.equal(joinHeard(["add a", "add a rug", "remove the desk"]), "add a rug remove the desk");
  assert.equal(joinHeard(["", "  "]), "");
});

test("spoken words become the message that a person would have typed", () => {
  for (const [said, text] of [
    ["um a calm two BHK in light oak", "A calm 2BHK in light oak"],
    ["a bright 3 b h k", "A bright 3BHK"],
    ["a to bhk in walnut", "A 2BHK in walnut"],
    ["make the sofa dark green add a rug", "Make the sofa dark green. Add a rug"],
    ["i want you to make the sofa green and add a rug", "I want you to make the sofa green and add a rug"],
    ["please don't move the bed", "Please don't move the bed"],
    ["make the desk 1,400 millimetres wide", "Make the desk 1400 mm wide"],
    ["Add a rug. Remove the desk.", "Add a rug. Remove the desk."],
    ["uh", ""],
  ] as const) assert.equal(tidySpoken(said), text, said);
});

test("what was typed before stays, and the limit holds", () => {
  assert.equal(withSpoken("Add a rug", ["remove the desk"], 100), "Add a rug. Remove the desk");
  assert.equal(withSpoken("Add a rug. ", ["remove the desk"], 100), "Add a rug. Remove the desk");
  assert.equal(withSpoken("Add a rug ", [], 100), "Add a rug ");
  assert.equal(withSpoken("", ["add a very large rug"], 10), "Add a very");
});

test("the chat's rules understand a message said in one breath", () => {
  const plan = templateById("2bhk")!.data;
  for (const [said, types] of [
    ["make the sofa dark green add a rug and a plant in the living room", ["RUG", "PLANT"]],
    ["add four chairs around the dining table", ["CHAIR", "CHAIR", "CHAIR", "CHAIR"]],
    ["add two bedside tables in the master bedroom make the king bed dark blue", ["NIGHTSTAND", "NIGHTSTAND"]],
  ] as const) {
    const r = readDesignRequest(plan, tidySpoken(said));
    assert.deepEqual(r.notUnderstood, [], said);
    assert.deepEqual(applyDesignPatch(plan, r.ops).data.items.slice(plan.items.length).map((i) => i.type), types, said);
  }
});
