import { test } from "node:test";
import assert from "node:assert/strict";
import { photoColourName, photoColours, photoLook, photoProductAsk, photoStyleOps, productColour } from "../src/design-photo.ts";
import { colourGap } from "../src/catalog.ts";
import { applyDesignPatch, checkDesign, templateById } from "../src/design.ts";

const home = () => structuredClone(templateById("2bhk")!.data);
type Box = [hex: string, x0: number, y0: number, x1: number, y1: number];
/** A drawn picture with a little noise, as light and shade would give. */
function picture(boxes: Box[], w = 96, h = 72) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const b = [...boxes].reverse().find(([, x0, y0, x1, y1]) => x >= x0 * w && x < x1 * w && y >= y0 * h && y < y1 * h)!, shade = ((x * 7 + y * 13) % 11) - 5, i = (y * w + x) * 4;
    [1, 3, 5].forEach((k, n) => { px[i + n] = parseInt(b[0].slice(k, k + 2), 16) + shade; }); px[i + 3] = 255;
  }
  return photoColours(px, w, h);
}
const room = () => picture([["#A9BBA5", 0, 0, 1, 0.7], ["#C08F5C", 0, 0.7, 1, 1], ["#3B5876", 0.25, 0.45, 0.75, 0.8], ["#5E3B26", 0.02, 0.4, 0.2, 0.75]]);
const like = (a: string | null, b: string) => assert.ok(a && colourGap(a, b) < 0.05, `${a} is not ${b}`);

test("the colours of a room, by where they are", () => {
  const c = room(), look = photoLook(c)!;
  assert.ok(Math.abs(c.reduce((s, x) => s + x.share, 0) - 1) < 1e-6);
  like(look.floor, "#C08F5C"); like(look.walls, "#A9BBA5"); like(look.fabric, "#3B5876"); like(look.wood, "#5E3B26");
  assert.deepEqual(room(), c, "the same picture gives the same colours");
});

test("colours are called what people call them", () => {
  assert.deepEqual(["#C08F5C", "#7A5239", "#3B5876", "#F2F1ED", "#A3B19B", "#9A9DA1"].map(photoColourName), ["oak", "walnut", "blue", "white", "sage green", "grey"]);
});

test("a picture of one colour, or none, does not break", () => {
  assert.equal(photoLook(picture([["#808080", 0, 0, 1, 1]]))!.walls, null);
  assert.equal(photoLook(photoColours(new Uint8ClampedArray(16), 2, 2)), null, "all clear");
});

test("the whole home takes the colours; what the customer chose stays; geometry does not change", () => {
  const data = home();
  data.rooms[0]!.surfaces = { walls: { finishId: "paint", colours: ["#112233"] } };
  const { ops, summary } = photoStyleOps(data, photoLook(room())!), next = applyDesignPatch(data, ops).data;
  like(next.style!.palette!.floor, "#C08F5C");
  assert.equal(next.rooms[0]!.surfaces!.walls!.colours![0], "#112233");
  assert.ok(next.rooms.filter((r) => r.type === "BEDROOM").every((r) => r.surfaces?.walls));
  assert.ok(next.rooms.filter((r) => r.type === "BATHROOM").every((r) => !r.surfaces?.walls));
  assert.deepEqual([next.items, next.openings, checkDesign(next, { base: data }).errors], [data.items, data.openings, []]);
  assert.match(summary, /Took the colours of your photo/); assert.match(summary, /keeps the finishes you chose/);
});

test("only the room that is named", () => {
  const data = home(), next = applyDesignPatch(data, photoStyleOps(data, photoLook(room())!, "like this in the kitchen").ops).data;
  assert.deepEqual(next.rooms.filter((r) => r.surfaces).map((r) => r.type), ["KITCHEN"]);
  assert.equal(next.style, null);
});

test("a product photo: the colour of the thing, not of the wall behind it, and only when a product is asked for", () => {
  const c = picture([["#F2F1ED", 0, 0, 1, 1], ["#34507A", 0.2, 0.3, 0.8, 0.75]]);
  like(productColour(c), "#34507A");
  const ask = photoProductAsk(home(), "Find a sofa like this under ₹60,000", c);
  assert.ok(ask && "searches" in ask);
  like(ask.searches[0]!.colour!, "#34507A");
  assert.deepEqual([ask.searches[0]!.type, ask.searches[0]!.maxPriceInr, ask.itemId], ["SOFA", 60_000, "sofa"]);
  const red = photoProductAsk(home(), "a sofa like this but in red", c);
  assert.ok(red && "searches" in red); assert.ok(colourGap(red.searches[0]!.colour!, "#34507A") > 0.1);
  for (const t of ["", "I like this", "Make my home look like this", "this for the bedroom"]) assert.equal(photoProductAsk(home(), t, c), null, t);
});
