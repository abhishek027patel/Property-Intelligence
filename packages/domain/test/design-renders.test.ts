import { test } from "node:test";
import assert from "node:assert/strict";
import { templateById } from "../src/design.ts";
import { mayAskForImage } from "../src/product-ask.ts";
import { clearedRender, readRenderAsk, renderData, renderDay, RENDER_LIMITS, settledRender, shownRender, tidyView, triedRender, usedToday, type DesignRender } from "../src/design-renders.ts";

const home = templateById("2bhk")!.data, living = home.rooms.find((r) => r.type === "LIVING")!;
const render = (o: Partial<DesignRender> = {}): DesignRender => ({ id: "RND-1", designId: "D", ownerId: "me", version: 1, view: { roomId: null, camera: null, roof: false, time: "DAY" }, key: "k", state: "QUEUED", tries: 0, createdAt: "2026-12-24T10:00:00.000Z", lease: null, file: null, readyAt: null, ...o });

test("chat: what asks for an image, of which room and at what time", () => {
  const ask = (t: string) => readRenderAsk(home, t);
  assert.deepEqual(ask("Make a realistic photo of the living room at night"), { roomId: living.id, time: "NIGHT" });
  assert.deepEqual(ask("photo-quality image of the kitchen"), { roomId: home.rooms.find((r) => r.type === "KITCHEN")!.id, time: null });
  assert.deepEqual(ask("Render the whole home in the evening"), { roomId: null, time: "EVENING" });
  assert.deepEqual(ask("make a photo-quality image"), { roomId: undefined, time: null });
  assert.deepEqual(ask(`render ${home.rooms.find((r) => r.type === "BEDROOM")!.name}`)?.roomId, home.rooms.find((r) => r.type === "BEDROOM")!.id);
  for (const t of ["add a photo frame", "find a sofa like the picture of this", "use the colours of the photo of my room", "make the kitchen L-shaped", "show it at night", "remove the realistic plant"]) assert.equal(ask(t), null, t);
  assert.equal(mayAskForImage("a photo of the hall ".repeat(20)), false);
});

test("a view is rounded so that nearly the same is the same, and must be near the home", () => {
  const at = (x: number) => tidyView(home, { roomId: living.id, roof: true, time: "DAY", camera: { eye: [x, 1.55, 1], at: [x + 0.007, 1.55, 1.007], fov: 56.3 } });
  assert.deepEqual(at(1.001), at(1.012));
  assert.deepEqual(at(1), { roomId: living.id, roof: false, time: "DAY", camera: { eye: [1, 1.55, 1], at: [1.7, 1.56, 1.7], fov: 56 } });
  assert.equal(at(900), null);
  assert.equal(at(Number.NaN), null);
  assert.equal(tidyView(home, { roomId: "nope", roof: false, time: "DAY", camera: null }), null);
  assert.equal(tidyView(home, { roomId: null, roof: false, time: "DAY", camera: { eye: [1, 1, 1], at: [1, 1, 1], fov: 50 } }), null);
});

test("the queue: one more try, then failed; nobody waits for ever", () => {
  const busy = render({ state: "RENDERING", tries: 1, lease: { id: "l", until: "2026-12-24T10:45:00.000Z" } });
  assert.equal(settledRender(busy, new Date("2026-12-24T10:30:00Z")), busy);
  assert.deepEqual(settledRender(busy, new Date("2026-12-24T10:45:00Z")), { ...busy, state: "QUEUED", lease: null });
  assert.equal(triedRender({ ...busy, tries: RENDER_LIMITS.tries }).state, "FAILED");
  assert.equal(settledRender(render(), new Date("2026-12-24T21:59:00Z")).state, "QUEUED");
  assert.equal(settledRender(render(), new Date("2026-12-24T22:01:00Z")).state, "FAILED");
});

test("the day is India's, and only images that were made or are being made count", () => {
  assert.equal(renderDay("2026-12-23T18:29:00Z"), "2026-12-23");
  assert.equal(renderDay("2026-12-23T18:31:00Z"), "2026-12-24");
  const all = [render({ id: "a", state: "READY" }), render({ id: "b", state: "FAILED" }), clearedRender(render({ id: "c", state: "READY" })), clearedRender(render({ id: "d" })), render({ id: "e", createdAt: "2026-12-23T10:00:00.000Z" })];
  assert.deepEqual(usedToday(all, new Date("2026-12-24T12:00:00Z")).map((r) => r.id), ["a", "c"]);
});

test("nothing anyone typed goes to the worker, and nothing internal to the customer", () => {
  const d = structuredClone(home); d.rooms[0]!.name = "Asha's room"; d.items[0]!.name = "Dadi's sofa"; d.style = { name: "Warm walnut", notes: "for Asha" };
  assert.doesNotMatch(JSON.stringify(renderData(d)), /Asha|Dadi/);
  const shown = JSON.stringify(shownRender(render({ state: "READY", lease: { id: "secret", until: "x" }, file: { objectKey: "designs/D/renders/RND-1", type: "image/jpeg", width: 1, height: 1, bytes: 1 } })));
  assert.doesNotMatch(shown, /secret|objectKey|designs\//);
});
