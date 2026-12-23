import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignPatch, type DesignData } from "@pi/domain/design";
import { homeScene, type SceneProduct } from "../src/scene.ts";
import { recolour } from "../src/recolour.ts";

const model = { version: "v1", phoneBytes: 1, fullBytes: 1, colourPart: "cloth" };
const product: SceneProduct = { id: "PRD-00000001", variants: [{ id: "a", name: "Grey", colour: "#808080" }, { id: "b", name: "Blue", colour: "#3355AA" }], model, width: 2000, depth: 900, height: 800 };
const data = (variantId: string): DesignData => ({
  rooms: [{ id: "r", name: "Room", type: "LIVING", x: 0, y: 0, width: 5000, depth: 5000, ceilingHeight: 2900, measurement: "MANUAL" }], openings: [], style: null,
  items: [{ id: "i", roomId: "r", type: "SOFA", name: "Test sofa", x: 1000, y: 1000, width: 2000, depth: 900, height: 800, rotation: 0, status: "PROPOSED", finish: null, product: { id: product.id, variantId } }],
});

test("a chosen product: its first colour is the model as it is, the others colour the part named", () => {
  assert.deepEqual(homeScene(data("a"), null, [product]).items[0]!.model, { productId: product.id, version: "v1", tint: null });
  assert.deepEqual(homeScene(data("b"), null, [product]).items[0]!.model!.tint, { part: "cloth", colour: "#3355AA" });
  assert.notEqual(homeScene(data("a"), null, [product]).items[0]!.key, homeScene(data("b"), null, [product]).items[0]!.key);
});

test("without a model, or when the product is no longer offered, the plain shape stays, in its colour", () => {
  assert.equal(homeScene(data("b"), null, []).items[0]!.model, null);
  const plain = homeScene(data("b"), null, [{ ...product, model: null }]).items[0]!;
  assert.equal(plain.model, null);
  assert.ok(plain.blocks.some((b) => b.colour === "#3355AA") && plain.blocks.length > 3);
});

test("another size, kind or finish is no longer that product; moving it still is", () => {
  const change = (set: object) => applyDesignPatch(data("a"), [{ op: "updateItem", id: "i", set }]).data.items[0]!.product;
  assert.ok(change({ x: 1500, rotation: 90 }));
  assert.equal(change({ width: 2300 }), undefined);
  assert.equal(change({ finish: "blue" }), undefined);
  assert.deepEqual(change({ width: 2100, product: { id: "PRD-00000002", variantId: "a" } }), { id: "PRD-00000002", variantId: "a" });
});

test("recolouring: the usual dot takes the colour, folds stay darker, empty areas do not count", () => {
  const px = Uint8ClampedArray.from([...Array(6).fill([0, 0, 0, 255]), ...Array(4).fill([200, 200, 200, 255]), [100, 100, 100, 255]].flat() as number[]);
  recolour(px, [50, 80, 120]);
  assert.deepEqual([...px.slice(24, 27)], [50, 80, 120]);
  assert.deepEqual([...px.slice(40, 43)], [25, 40, 60]);
  assert.deepEqual([...px.slice(0, 4)], [0, 0, 0, 255]);
});
