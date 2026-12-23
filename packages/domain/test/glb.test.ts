import { test } from "node:test";
import assert from "node:assert/strict";
import { checkGlb, MODEL_LIMITS, modelProblems, packGlb, pictureSize, placeGlb, placedShapes, readAccessor, readGlb } from "../src/glb.ts";
import { modelFit, publishProblems, shownProduct, withModel, type Product, type ProductModel } from "../src/catalog.ts";
import { boxGlb } from "./helpers/box-glb.ts";

const size = { width: 2000, depth: 900, height: 800 };
const says = (bytes: Uint8Array, re: RegExp) => assert.ok(checkGlb(bytes).problems.some((p) => re.test(p)), `${re}: ${checkGlb(bytes).problems.join(" ")}`);

test("a plain model: its real size, where it stands, and what it is made of", () => {
  const c = checkGlb(boxGlb(2, 0.8, 0.9));
  assert.deepEqual(c.problems, []);
  assert.deepEqual([c.facts!.width, c.facts!.depth, c.facts!.height, c.facts!.triangles, c.facts!.materials, c.facts!.off], [2000, 900, 800, 12, ["cloth"], { x: 0, floor: 0, z: 0 }]);
  assert.deepEqual(modelProblems(c, size, "phone"), []);
});

test("files that cannot be used are refused with a reason, and broken ones never crash the reader", () => {
  const good = boxGlb(2, 0.8, 0.9);
  says(new TextEncoder().encode("this is only a text file"), /not a GLB/); says(good.slice(0, -20), /cut off/); says(new Uint8Array(3), /not a GLB/);
  says(boxGlb(1, 1, 1, (j) => { j.extensionsRequired = ["KHR_draco_mesh_compression"]; }), /draco/i);
  says(boxGlb(1, 1, 1, (j) => { j.images = [{ uri: "https://example.com/a.png" }]; }), /other files or web/);
  says(boxGlb(1, 1, 1, (j) => { j.skins = [{}]; }), /skeleton/);
  says(boxGlb(1, 1, 1, (j) => { j.meshes![0]!.primitives[0]!.mode = 1; }), /lines or points/);
  says(boxGlb(1, 1, 1, (j) => { j.scenes = []; }), /no shape/);
  says(boxGlb(1, 1, 1, (j) => { j.accessors![0]!.count = 1e9; }), /damaged/);
  says(boxGlb(1, 1, 1, (j) => { j.accessors![0]!.count = 10; }), /damaged/);
  says(boxGlb(1, 1, 1, (j) => { j.bufferViews![0]!.byteOffset = -4; }), /damaged/);
  says(boxGlb(1, 1, 1, (j) => { j.nodes![0]!.children = [0]; }), /damaged/);
  says(boxGlb(1, 1, 1, (j) => { j.nodes![0]!.mesh = 9; }), /damaged/);
  // Any byte changed: a reason or a clean read, never an exception.
  for (let i = 12; i < good.length; i += 7) { const b = good.slice(); b[i] = b[i]! ^ 0xff; assert.ok(Array.isArray(checkGlb(b).problems)); }
});

test("the size must be the product's within 2%, standing on the floor in the middle", () => {
  const p = (b: Uint8Array) => modelProblems(checkGlb(b), size, "full").join(" ");
  assert.equal(p(boxGlb(2.03, 0.8, 0.9)), "");
  assert.match(p(boxGlb(2.1, 0.8, 0.9)), /2,100 mm in width/);
  assert.match(p(boxGlb(2, 0.8, 0.9, undefined, [0, 0.1, 0])), /stand on the floor/);
});

test("placing: turned, scaled and put on the floor; its front comes round to where it should be", () => {
  const off = boxGlb(200, 80, 90, undefined, [300, 40, -70]);
  const straight = checkGlb(placeGlb(off, { turn: 0, scale: 0.01 })).facts!, side = checkGlb(placeGlb(off, { turn: 90, scale: 0.01 })).facts!;
  assert.deepEqual([straight.width, straight.depth, straight.height, straight.off], [2000, 900, 800, { x: 0, floor: 0, z: 0 }]);
  assert.deepEqual([side.width, side.depth], [900, 2000]);
  // A side that looked right (+x) looks at you (+z) after one quarter turn clockwise, seen from above.
  const m = placedShapes(readGlb(placeGlb(boxGlb(1, 1, 1), { turn: 90, scale: 1 })).json)[0]!.matrix;
  assert.deepEqual([Math.round(m[0]!), Math.round(m[2]!)], [0, 1]);
  assert.throws(() => placeGlb(off, { turn: 0, scale: 0 }));
});

test("packing keeps the shape, drops what is not drawn, and passes each picture on once", async () => {
  // The smallest PNG head there is: only its size is read.
  const png = new Uint8Array(33); new DataView(png.buffer).setUint32(0, 0x89504e47); new DataView(png.buffer).setUint32(16, 2048); new DataView(png.buffer).setUint32(20, 1024);
  assert.deepEqual(pictureSize(png), { width: 2048, height: 1024, type: "image/png" });
  const plain = readGlb(boxGlb(2, 0.8, 0.9)), bin = new Uint8Array(plain.bin.byteLength + 36);
  bin.set(plain.bin); bin.set(png, plain.bin.byteLength);
  const { writeGlb } = await import("../src/glb.ts");
  const j = plain.json;
  j.bufferViews!.push({ buffer: 0, byteOffset: plain.bin.byteLength, byteLength: 33 });
  Object.assign(j, { images: [{ bufferView: 4, mimeType: "image/png" }], textures: [{ source: 0 }], cameras: [{}], animations: [{}] });
  j.materials![0]!.pbrMetallicRoughness = { baseColorTexture: { index: 0 } }; j.materials![0]!.occlusionTexture = { index: 0 };
  j.buffers![0]!.byteLength = bin.byteLength;
  let asked = 0;
  const small = await packGlb(writeGlb({ json: j, bin }), async (p) => { asked++; const b = p.bytes.slice(); new DataView(b.buffer).setUint32(16, 512); new DataView(b.buffer).setUint32(20, 256); return { bytes: b, type: p.type }; });
  const c = checkGlb(small), g = readGlb(small);
  assert.equal(asked, 1);
  assert.deepEqual([c.problems, c.facts!.width, c.facts!.triangles, c.facts!.pictures[0]!.width], [[], 2000, 12, 512]);
  assert.ok(!("animations" in g.json) && !("cameras" in g.json) && !g.json.materials![0]!.occlusionTexture);
  assert.equal(readAccessor(g, g.json.meshes![0]!.primitives[0]!.attributes.TEXCOORD_0!).count, 24);
  assert.ok(small.byteLength < MODEL_LIMITS.phoneBytes);
});

test("a model goes with its product: size, colours and a new check once customers saw it", () => {
  const file = { key: "catalog/secret-place.glb", bytes: 1000, sha256: "a".repeat(64) }, model: ProductModel = { phone: file, full: file, ...size, triangles: 12, materials: ["cloth"], colourPart: null, sourceName: "Secret name", addedAt: "2026-12-23T00:00:00Z", addedBy: "Asha" };
  const p: Product = { id: "PRD-1", name: "Test sofa", type: "SOFA", brand: null, ...size, sizeSource: "Measured in a test", description: "", variants: [{ id: "a", name: "Grey", colour: "#888888" }], prices: [], seller: null, rights: { basis: "CC0", author: "Maker", sourceUrl: "https://example.com", proof: "Saved page", checkedOn: "2026-12-20", endsOn: null }, status: "PUBLISHED", createdAt: "", createdBy: "", updatedAt: "", updatedBy: "", publishedAt: null, publishedBy: null, note: null };
  const next = withModel(p, model, { name: "Ravi", at: "2026-12-23T10:00:00Z" });
  assert.deepEqual([next.status, publishProblems(next, "2026-12-23")], ["REVIEW", []]);
  assert.match(publishProblems({ ...next, width: 2200 }, "2026-12-23").join(), /not the size/);
  const two = { ...next, variants: [...next.variants, { id: "b", name: "Blue", colour: "#3355AA" }] };
  assert.match(modelFit(two, model).join(), /more than one colour/);
  assert.deepEqual(modelFit(two, { ...model, colourPart: "cloth" }), []);
  assert.match(modelFit(two, { ...model, colourPart: "legs" }).join(), /not in the 3D model/);
  const shown = shownProduct(next, null, "2026-12-23");
  assert.deepEqual(shown.model, { version: "a".repeat(16), phoneBytes: 1000, fullBytes: 1000, colourPart: null });
  assert.ok(!/Secret|secret|Asha/.test(JSON.stringify(shown)));
  assert.equal(shownProduct(p, null, "2026-12-23").model, null);
});
