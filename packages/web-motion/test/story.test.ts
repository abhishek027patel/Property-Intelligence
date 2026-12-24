import { test } from "node:test";
import assert from "node:assert/strict";
import { STEP_LINE, storyAt } from "../src/story.ts";

test("a step starts when its top reaches the line, and the story stays between its ends", () => {
  const screen = 1000, line = screen * STEP_LINE, at = (top: number) => storyAt(top, 5000, 5, screen);
  assert.equal(at(line), 0);
  assert.equal(at(line - 1000), 1);
  assert.equal(at(line - 2500), 2.5);
  assert.equal(at(4000), 0);
  assert.equal(at(-9000), 5);
  assert.equal(storyAt(0, 0, 5, screen), 0);
});
