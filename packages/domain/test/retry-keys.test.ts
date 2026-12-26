import { test } from "node:test";
import assert from "node:assert/strict";
import { retryKeys } from "../src/retry-keys.ts";

test("a request whose answer was lost keeps its key; one that was answered gets a new one", () => {
  let n = 0, at = 0;
  const keys = retryKeys(() => `k${++n}`, () => at);
  assert.equal(keys.keyFor("ask"), "k1");
  assert.equal(keys.keyFor("other"), "k2");
  assert.equal(keys.keyFor("ask"), "k1", "no answer: the same request");
  keys.answered("ask", 503);
  assert.equal(keys.keyFor("ask"), "k1", "still being handled, or a server that fell over");
  keys.answered("ask", 201);
  assert.equal(keys.keyFor("ask"), "k3", "done: asking again is a new request");
  keys.answered("ask", 422);
  assert.equal(keys.keyFor("ask"), "k4", "refused: corrected or not, it is looked at again");
  at = 11 * 60_000;
  assert.equal(keys.keyFor("ask"), "k5", "forgotten after ten minutes");
});
