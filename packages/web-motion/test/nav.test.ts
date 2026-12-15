import assert from "node:assert/strict";
import { test } from "node:test";
import { NAV_DEFAULTS, nextNavState } from "../src/nav.ts";

const shown = { hidden: false, scrolled: true };
const hidden = { hidden: true, scrolled: true };

test("always shown near the top of the page", () => {
  assert.deepEqual(nextNavState(hidden, 40, 60), { hidden: false, scrolled: true });
  assert.deepEqual(nextNavState(shown, 10, 0), { hidden: false, scrolled: false });
});

test("hides when scrolling down, comes back when scrolling up", () => {
  assert.equal(nextNavState(shown, 400, 460).hidden, true);
  assert.equal(nextNavState(hidden, 460, 420).hidden, false);
});

test("small movements keep the current state", () => {
  assert.equal(nextNavState(shown, 400, 404).hidden, false);
  assert.equal(nextNavState(hidden, 400, 396).hidden, true);
});

test("the top limit can be changed", () => {
  assert.equal(nextNavState(shown, 150, 200, { ...NAV_DEFAULTS, revealTop: 300 }).hidden, false);
});
