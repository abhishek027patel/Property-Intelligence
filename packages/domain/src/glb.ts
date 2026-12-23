/**
 * 3D model files (GLB) for the catalogue (studio-3d-plan 8.3): read one, say what is wrong with it, turn and scale it to
 * the way the Studio draws furniture, and pack it with smaller pictures. Bytes in, bytes out: no React, no three.js.
 *
 * The Studio's way: metres, front towards +z, standing on the floor with its middle at 0,0. Files hold everything
 * themselves; compressed shapes (Draco, Meshopt) and KTX2 pictures need code the Studio's security policy does not allow.
 */

type Json = Record<string, unknown>;
type Accessor = { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; sparse?: unknown };
type View = { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number };
type Primitive = { attributes: Record<string, number>; indices?: number; material?: number; mode?: number; targets?: unknown[]; extensions?: Json };
type Node = { name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; skin?: number };
type TextureRef = { index: number; texCoord?: number; extensions?: Json; scale?: number; strength?: number };
export type GltfMaterial = { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[]; baseColorTexture?: TextureRef; metallicFactor?: number; roughnessFactor?: number; metallicRoughnessTexture?: TextureRef }; normalTexture?: TextureRef; occlusionTexture?: TextureRef; emissiveTexture?: TextureRef; emissiveFactor?: number[]; alphaMode?: "OPAQUE" | "MASK" | "BLEND"; alphaCutoff?: number; doubleSided?: boolean; extensions?: Json };
export type Gltf = {
  asset?: { version?: string }; scene?: number; scenes?: { nodes?: number[] }[]; nodes?: Node[]; meshes?: { name?: string; primitives: Primitive[] }[];
  materials?: GltfMaterial[]; textures?: { source?: number; sampler?: number; extensions?: { EXT_texture_webp?: { source?: number } } }[]; images?: { uri?: string; mimeType?: string; bufferView?: number }[]; samplers?: Json[];
  accessors?: Accessor[]; bufferViews?: View[]; buffers?: { uri?: string; byteLength: number }[]; extensionsUsed?: string[]; extensionsRequired?: string[]; skins?: unknown[]; animations?: unknown[];
};
export type Glb = { json: Gltf; bin: Uint8Array };

/** What the Studio can draw beyond plain glTF 2.0. Others may be listed as used, never as required. */
const UNDERSTOOD = ["EXT_texture_webp", "KHR_texture_transform", "KHR_materials_specular", "KHR_materials_ior", "KHR_materials_clearcoat", "KHR_materials_sheen"];
const MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;

export class ModelError extends Error {}
const bad = (why: string): never => { throw new ModelError(why); };

export function readGlb(bytes: Uint8Array): Glb {
  if (bytes.byteLength < 20) bad("This is not a GLB file.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) bad("This is not a GLB file. Export the model as “glTF Binary (.glb)”.");
  if (view.getUint32(4, true) !== 2) bad("Only glTF version 2 files can be used.");
  if (view.getUint32(8, true) !== bytes.byteLength) bad("The file is damaged or was cut off.");
  let json: Gltf | null = null, bin = new Uint8Array(0);
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const length = view.getUint32(at, true), kind = view.getUint32(at + 4, true), end = at + 8 + length;
    if (end > bytes.byteLength) bad("The file is damaged or was cut off.");
    const chunk = bytes.subarray(at + 8, end);
    if (kind === JSON_CHUNK && !json) { try { json = JSON.parse(new TextDecoder().decode(chunk)) as Gltf; } catch { bad("The file is damaged."); } }
    else if (kind === BIN_CHUNK && !bin.byteLength) bin = new Uint8Array(chunk);
    at = end;
  }
  if (!json || typeof json !== "object") bad("The file is damaged.");
  return { json: json!, bin };
}

export function writeGlb({ json, bin }: Glb): Uint8Array {
  const pad = (n: number) => (4 - (n % 4)) % 4, text = new TextEncoder().encode(JSON.stringify(json)), a = text.byteLength + pad(text.byteLength), b = bin.byteLength + pad(bin.byteLength), total = 12 + 8 + a + 8 + b;
  const out = new Uint8Array(total), view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
  view.setUint32(12, a, true); view.setUint32(16, JSON_CHUNK, true); out.fill(0x20, 20, 20 + a); out.set(text, 20);
  view.setUint32(20 + a, b, true); view.setUint32(24 + a, BIN_CHUNK, true); out.set(bin, 28 + a);
  return out;
}

/* ---------- Reading shapes ---------- */

const PARTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const KINDS: Record<number, { size: number; most: number; get: (v: DataView, at: number) => number }> = {
  5120: { size: 1, most: 127, get: (v, at) => v.getInt8(at) }, 5121: { size: 1, most: 255, get: (v, at) => v.getUint8(at) }, 5122: { size: 2, most: 32767, get: (v, at) => v.getInt16(at, true) },
  5123: { size: 2, most: 65535, get: (v, at) => v.getUint16(at, true) }, 5125: { size: 4, most: 1, get: (v, at) => v.getUint32(at, true) }, 5126: { size: 4, most: 1, get: (v, at) => v.getFloat32(at, true) },
};
const MOST_NUMBERS = 6_000_000;

/** The numbers of one accessor, checked against the file so a broken one can never read past its end. */
export function readAccessor(glb: Glb, index: number): { values: Float32Array | Uint32Array; parts: number; count: number } {
  const a = glb.json.accessors?.[index] ?? bad("The file is damaged."), kind = KINDS[a.componentType] ?? bad("The file is damaged."), parts = PARTS[a.type] ?? bad("The file holds shapes the Studio cannot read.");
  if (a.sparse || a.bufferView === undefined) bad("The file holds shapes the Studio cannot read. Export it again as a plain GLB.");
  const v = glb.json.bufferViews?.[a.bufferView!] ?? bad("The file is damaged."), stride = v.byteStride ?? kind.size * parts, start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  if (!Number.isInteger(a.count) || a.count < 0 || a.count * parts > MOST_NUMBERS || !Number.isInteger(start) || start < 0 || !Number.isInteger(stride) || stride < kind.size * parts || (a.count > 0 && start + stride * (a.count - 1) + kind.size * parts > Math.min(glb.bin.byteLength, (v.byteOffset ?? 0) + v.byteLength))) bad("The file is damaged.");
  const view = new DataView(glb.bin.buffer, glb.bin.byteOffset, glb.bin.byteLength), values = a.componentType === 5125 || (parts === 1 && a.componentType !== 5126) ? new Uint32Array(a.count * parts) : new Float32Array(a.count * parts);
  for (let i = 0, n = 0; i < a.count; i++) for (let k = 0; k < parts; k++, n++) { const x = kind.get(view, start + i * stride + k * kind.size); values[n] = a.normalized ? Math.max(-1, x / kind.most) : x; }
  return { values, parts, count: a.count };
}

export type Matrix = number[];
const ONE: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const times = (a: Matrix, b: Matrix): Matrix => Array.from({ length: 16 }, (_, i) => { const c = i >> 2, r = i & 3; return a[r]! * b[c * 4]! + a[r + 4]! * b[c * 4 + 1]! + a[r + 8]! * b[c * 4 + 2]! + a[r + 12]! * b[c * 4 + 3]!; });
function matrixOf(n: Node): Matrix {
  if (n.matrix?.length === 16) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1], [tx, ty, tz] = n.translation ?? [0, 0, 0] as number[];
  const [X, Y, Z, W, SX, SY, SZ] = [x!, y!, z!, w!, sx!, sy!, sz!];
  return [(1 - 2 * (Y * Y + Z * Z)) * SX, 2 * (X * Y + Z * W) * SX, 2 * (X * Z - Y * W) * SX, 0, 2 * (X * Y - Z * W) * SY, (1 - 2 * (X * X + Z * Z)) * SY, 2 * (Y * Z + X * W) * SY, 0, 2 * (X * Z + Y * W) * SZ, 2 * (Y * Z - X * W) * SZ, (1 - 2 * (X * X + Y * Y)) * SZ, 0, tx!, ty!, tz!, 1];
}
export type Placed = { primitive: Primitive; matrix: Matrix };
/** Every shape in the scene with where it stands, parents applied. */
export function placedShapes(json: Gltf): Placed[] {
  const out: Placed[] = [], roots = json.scenes?.[json.scene ?? 0]?.nodes ?? [], seen = new Set<number>();
  const walk = (i: number, above: Matrix) => {
    const n = json.nodes?.[i];
    if (!n || seen.has(i)) return void bad("The file is damaged.");
    seen.add(i);
    const matrix = times(above, matrixOf(n));
    if (matrix.some((x) => !Number.isFinite(x))) bad("The file is damaged.");
    if (n.mesh !== undefined) for (const primitive of json.meshes?.[n.mesh]?.primitives ?? bad("The file is damaged.")) out.push({ primitive, matrix });
    for (const c of n.children ?? []) walk(c, matrix);
  };
  for (const r of roots) walk(r, ONE);
  return out;
}

type Bounds = { min: [number, number, number]; max: [number, number, number] };
function boundsOf(glb: Glb): Bounds | null {
  const min: Bounds["min"] = [Infinity, Infinity, Infinity], max: Bounds["max"] = [-Infinity, -Infinity, -Infinity], read = new Map<number, Float32Array | Uint32Array>();
  for (const { primitive, matrix: m } of placedShapes(glb.json)) {
    const at = primitive.attributes.POSITION;
    if (at === undefined) continue;
    let p = read.get(at);
    if (!p) { const a = readAccessor(glb, at); if (a.parts !== 3) bad("The file is damaged."); p = a.values; read.set(at, p); }
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { const v = m[k]! * p[i]! + m[k + 4]! * p[i + 1]! + m[k + 8]! * p[i + 2]! + m[k + 12]!; if (v < min[k]!) min[k] = v; if (v > max[k]!) max[k] = v; }
  }
  return min.every(Number.isFinite) && max.every(Number.isFinite) ? { min, max } : null;
}

/** Width and height of a PNG, JPEG or WebP picture from its first bytes; null for anything else. */
export function pictureSize(b: Uint8Array): { width: number; height: number; type: "image/png" | "image/jpeg" | "image/webp" } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.byteLength;
  if (n > 24 && v.getUint32(0) === 0x89504e47) return { width: v.getUint32(16), height: v.getUint32(20), type: "image/png" };
  if (n > 30 && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {
    const kind = v.getUint32(12), type = "image/webp" as const;
    if (kind === 0x56503820) return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff, type };
    if (kind === 0x5650384c) { const x = v.getUint32(21, true); return { width: (x & 0x3fff) + 1, height: ((x >> 14) & 0x3fff) + 1, type }; }
    if (kind === 0x56503858) return { width: 1 + (v.getUint32(24, true) & 0xffffff), height: 1 + ((v.getUint32(26, true) >> 8) & 0xffffff), type };
  }
  if (n > 4 && v.getUint16(0) === 0xffd8) for (let at = 2; at + 9 < n; ) {
    if (b[at] !== 0xff) return null;
    const mark = b[at + 1]!;
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { width: v.getUint16(at + 7), height: v.getUint16(at + 5), type: "image/jpeg" };
    at += 2 + v.getUint16(at + 2);
  }
  return null;
}

/* ---------- Checking ---------- */

export const MODEL_LIMITS = { triangles: 60_000, materials: 12, pictures: 16, phoneBytes: 700_000, fullBytes: 2_500_000, sourceBytes: 40_000_000, phonePx: 512, fullPx: 1024, sourcePx: 8192, sizeOff: 0.02 } as const;
/** How far a model's size may be from the product's, in mm: 2%, and at least 5. */
export const sizeSlack = (mm: number) => Math.max(5, mm * MODEL_LIMITS.sizeOff);
export const MODEL_QUALITIES = ["phone", "full"] as const;
export type ModelQuality = (typeof MODEL_QUALITIES)[number];
export type ModelFacts = {
  /** Millimetres, as it stands in the file. */
  width: number; depth: number; height: number;
  /** How far it is from standing on the floor with its middle at 0,0, in mm. */
  off: { x: number; floor: number; z: number };
  triangles: number; materials: string[]; pictures: { width: number; height: number; bytes: number }[]; bytes: number;
};
export type ModelCheck = { facts: ModelFacts | null; problems: string[] };

/** What a file is and why the Studio cannot use it. Never throws. */
export function checkGlb(bytes: Uint8Array): ModelCheck {
  try {
    const glb = readGlb(bytes), { json } = glb, problems: string[] = [];
    const needs = (json.extensionsRequired ?? []).filter((x) => !UNDERSTOOD.includes(x));
    if (needs.length) problems.push(`The file needs ${needs.join(", ")}, which the Studio cannot read. Export it without compression.`);
    if ((json.buffers ?? []).some((b) => b.uri !== undefined) || (json.images ?? []).some((i) => i.uri !== undefined)) problems.push("The file points to other files or web addresses. Export everything into one GLB.");
    if (json.skins?.length || (json.nodes ?? []).some((n) => n.skin !== undefined)) problems.push("The model has a skeleton for animation. Export it without one.");
    if (needs.length) return { facts: null, problems };
    let triangles = 0;
    for (const { primitive: p } of placedShapes(json)) {
      if ((p.mode ?? 4) !== 4) { problems.push("The model has lines or points. Export triangles only."); continue; }
      if (p.targets?.length) problems.push("The model has shapes that change. Export it without shape keys.");
      const count = json.accessors?.[p.indices ?? p.attributes.POSITION ?? -1]?.count ?? 0;
      triangles += Math.floor(count / 3);
      if (p.indices !== undefined) { const top = json.accessors?.[p.attributes.POSITION ?? -1]?.count ?? 0; if (readAccessor(glb, p.indices).values.some((i) => i >= top)) bad("The file is damaged."); }
    }
    const pictures = (json.images ?? []).flatMap((i) => {
      const v = i.bufferView === undefined ? undefined : json.bufferViews?.[i.bufferView];
      if (!v) return [];
      const start = v.byteOffset ?? 0;
      if (start < 0 || start + v.byteLength > glb.bin.byteLength) return bad("The file is damaged.");
      const s = pictureSize(glb.bin.subarray(start, start + v.byteLength));
      if (!s) { problems.push("A picture in the file is not PNG, JPEG or WebP."); return []; }
      return [{ width: s.width, height: s.height, bytes: v.byteLength }];
    });
    if (triangles > MODEL_LIMITS.triangles) problems.push(`The model has ${triangles.toLocaleString("en-IN")} triangles; the most is ${MODEL_LIMITS.triangles.toLocaleString("en-IN")}. Simplify it in Blender (Decimate).`);
    if ((json.materials?.length ?? 0) > MODEL_LIMITS.materials) problems.push(`The model has more than ${MODEL_LIMITS.materials} materials. Join some in Blender.`);
    if (pictures.length > MODEL_LIMITS.pictures) problems.push(`The model has more than ${MODEL_LIMITS.pictures} pictures.`);
    if (pictures.some((p) => Math.max(p.width, p.height) > MODEL_LIMITS.sourcePx || !p.width || !p.height)) problems.push("A picture in the model is too large.");
    const b = boundsOf(glb);
    if (!b || !triangles) return { facts: null, problems: [...problems, "The file has no shape to show."] };
    const mm = (x: number) => Math.round(x * 1000);
    const facts: ModelFacts = {
      width: mm(b.max[0] - b.min[0]), height: mm(b.max[1] - b.min[1]), depth: mm(b.max[2] - b.min[2]), off: { x: mm((b.min[0] + b.max[0]) / 2), floor: mm(b.min[1]), z: mm((b.min[2] + b.max[2]) / 2) },
      triangles, materials: (json.materials ?? []).map((m, i) => (typeof m.name === "string" && m.name.trim() ? m.name.slice(0, 80) : `Material ${i + 1}`)), pictures, bytes: bytes.byteLength,
    };
    return { facts, problems: [...new Set(problems)] };
  } catch (e) {
    return { facts: null, problems: [e instanceof ModelError ? e.message : "The file is damaged."] };
  }
}

/** Whether a prepared file is the size of the product, stands on the floor, and is small enough to send. */
export function modelProblems(c: ModelCheck, product: { width: number; depth: number; height: number }, quality: ModelQuality): string[] {
  const out = [...c.problems], f = c.facts;
  if (!f) return out;
  for (const k of ["width", "depth", "height"] as const) if (Math.abs(f[k] - product[k]) > sizeSlack(product[k])) out.push(`The model is ${f[k].toLocaleString("en-IN")} mm in ${k}, the product ${product[k].toLocaleString("en-IN")} mm. They may differ by 2%.`);
  if (Math.abs(f.off.x) > 5 || Math.abs(f.off.z) > 5 || Math.abs(f.off.floor) > 5) out.push("The model does not stand on the floor with its middle at the centre.");
  const most = quality === "phone" ? MODEL_LIMITS.phoneBytes : MODEL_LIMITS.fullBytes, px = quality === "phone" ? MODEL_LIMITS.phonePx : MODEL_LIMITS.fullPx;
  if (f.bytes > most) out.push(`The ${quality === "phone" ? "phone" : "computer"} file is ${Math.ceil(f.bytes / 1000).toLocaleString("en-IN")} KB; the most is ${(most / 1000).toLocaleString("en-IN")} KB.`);
  if (f.pictures.some((p) => Math.max(p.width, p.height) > px)) out.push(`Pictures in the ${quality === "phone" ? "phone" : "computer"} file are larger than ${px} px.`);
  return out;
}

/* ---------- Preparing ---------- */

export type Turn = 0 | 90 | 180 | 270;
/** Turns the model (seen from above, clockwise), scales it, and stands it on the floor with its middle at 0,0. */
export function placeGlb(bytes: Uint8Array, to: { turn: Turn; scale: number }): Uint8Array {
  if (!(to.scale > 0 && Number.isFinite(to.scale))) bad("The scale must be more than zero.");
  const glb = readGlb(bytes), json = structuredClone(glb.json), k = to.scale, [c, s] = ({ 0: [1, 0], 90: [0, -1], 180: [-1, 0], 270: [0, 1] } as const)[to.turn];
  const scene = json.scenes?.[json.scene ?? 0] ?? bad("The file has no shape to show."), nodes = (json.nodes ??= []);
  const node: Node = { name: "placed", matrix: [c * k, 0, -s * k, 0, 0, k, 0, 0, s * k, 0, c * k, 0, 0, 0, 0, 1], children: scene.nodes ?? [] };
  nodes.push(node);
  scene.nodes = [nodes.length - 1];
  const b = boundsOf({ json, bin: glb.bin }) ?? bad("The file has no shape to show.");
  node.matrix![12] = -(b.min[0] + b.max[0]) / 2; node.matrix![13] = -b.min[1]; node.matrix![14] = -(b.min[2] + b.max[2]) / 2;
  return writeGlb({ json, bin: glb.bin });
}

export type Picture = { bytes: Uint8Array; type: string };
/**
 * Writes the file again with only what the Studio draws: shapes with positions, normals and one set of picture
 * coordinates, and the pictures its materials use, each passed through `shrink`. `colour` is false for pictures that hold
 * numbers (bumps, shine), which must not be made too rough.
 */
export async function packGlb(bytes: Uint8Array, shrink: (p: Picture, colour: boolean) => Promise<Picture>): Promise<Uint8Array> {
  const glb = readGlb(bytes), old = glb.json, chunks: Uint8Array[] = [], views: View[] = [];
  let length = 0;
  const put = (b: Uint8Array, target?: number): number => {
    const gap = (4 - (length % 4)) % 4;
    if (gap) chunks.push(new Uint8Array(gap));
    views.push({ buffer: 0, byteOffset: length + gap, byteLength: b.byteLength, ...(target ? { target } : {}) });
    chunks.push(b); length += gap + b.byteLength;
    return views.length - 1;
  };
  const accessors: (Accessor & { min?: number[]; max?: number[] })[] = [], moved = new Map<number, number>();
  const keep = (i: number, index: boolean): number => {
    const had = moved.get(i);
    if (had !== undefined) return had;
    const { values, parts, count } = readAccessor(glb, i), type = Object.keys(PARTS).find((k) => PARTS[k] === parts)!;
    const small = index && values.every((v) => v < 65535), data = index ? (small ? Uint16Array.from(values) : Uint32Array.from(values)) : Float32Array.from(values);
    const a: (typeof accessors)[number] = { bufferView: put(new Uint8Array(data.buffer), index ? 34963 : 34962), componentType: index ? (small ? 5123 : 5125) : 5126, count, type };
    if (parts === 3) { a.min = [0, 1, 2].map((k) => { let m = Infinity; for (let n = k; n < data.length; n += 3) m = Math.min(m, data[n]!); return m; }); a.max = [0, 1, 2].map((k) => { let m = -Infinity; for (let n = k; n < data.length; n += 3) m = Math.max(m, data[n]!); return m; }); }
    accessors.push(a); moved.set(i, accessors.length - 1);
    return accessors.length - 1;
  };
  const images: NonNullable<Gltf["images"]> = [], textures: NonNullable<Gltf["textures"]> = [], packed = new Map<string, number>();
  let webp = false;
  const picture = async (t: TextureRef | undefined, colour: boolean): Promise<{ texture?: TextureRef }> => {
    if (!t) return {};
    const texture = old.textures?.[t.index], source = texture?.extensions?.EXT_texture_webp?.source ?? texture?.source, img = source === undefined ? undefined : old.images?.[source], v = img?.bufferView === undefined ? undefined : old.bufferViews?.[img.bufferView];
    if (!v) return {};
    const key = `${source}|${colour}`;
    let index = packed.get(key);
    if (index === undefined) {
      const raw = glb.bin.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), p = await shrink({ bytes: raw, type: pictureSize(raw)?.type ?? bad("A picture in the file is not PNG, JPEG or WebP.") }, colour);
      images.push({ bufferView: put(p.bytes), mimeType: p.type });
      const isWebp = p.type === "image/webp";
      webp ||= isWebp;
      textures.push(isWebp ? { sampler: 0, extensions: { EXT_texture_webp: { source: images.length - 1 } } } : { sampler: 0, source: images.length - 1 });
      index = textures.length - 1;
      packed.set(key, index);
    }
    return { texture: { index, ...(t.extensions?.KHR_texture_transform ? { extensions: { KHR_texture_transform: t.extensions.KHR_texture_transform } } : {}), ...(t.scale !== undefined ? { scale: t.scale } : {}), ...(t.strength !== undefined ? { strength: t.strength } : {}) } };
  };
  const shapes = placedShapes(old), meshes: NonNullable<Gltf["meshes"]> = [], nodes: Node[] = [];
  for (const { primitive: p, matrix } of shapes) {
    const attributes: Record<string, number> = {};
    for (const k of ["POSITION", "NORMAL", "TEXCOORD_0"]) if (p.attributes[k] !== undefined) attributes[k] = keep(p.attributes[k]!, false);
    meshes.push({ primitives: [{ attributes, ...(p.indices !== undefined ? { indices: keep(p.indices, true) } : {}), ...(p.material !== undefined ? { material: p.material } : {}) }] });
    nodes.push({ mesh: meshes.length - 1, matrix });
  }
  const materials: GltfMaterial[] = [];
  for (const m of old.materials ?? []) {
    const pbr = m.pbrMetallicRoughness ?? {}, base = await picture(pbr.baseColorTexture, true), shine = await picture(pbr.metallicRoughnessTexture, false), bumps = await picture(m.normalTexture, false);
    materials.push({
      ...(m.name ? { name: m.name } : {}), ...(m.alphaMode && m.alphaMode !== "OPAQUE" ? { alphaMode: m.alphaMode } : {}), ...(m.alphaCutoff !== undefined ? { alphaCutoff: m.alphaCutoff } : {}), ...(m.doubleSided ? { doubleSided: true } : {}),
      pbrMetallicRoughness: { ...(pbr.baseColorFactor ? { baseColorFactor: pbr.baseColorFactor } : {}), ...(base.texture ? { baseColorTexture: base.texture } : {}), metallicFactor: pbr.metallicFactor ?? 1, roughnessFactor: pbr.roughnessFactor ?? 1, ...(shine.texture ? { metallicRoughnessTexture: shine.texture } : {}) },
      ...(bumps.texture ? { normalTexture: bumps.texture } : {}),
    });
  }
  const moves = JSON.stringify(materials).includes("KHR_texture_transform"), extensions = [...(webp ? ["EXT_texture_webp"] : []), ...(moves ? ["KHR_texture_transform"] : [])], bin = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { bin.set(c, at); at += c.byteLength; }
  const json: Gltf = { asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, ...(materials.length ? { materials } : {}), ...(textures.length ? { textures, images, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] } : {}), accessors, bufferViews: views, buffers: [{ byteLength: length }], ...(extensions.length ? { extensionsUsed: extensions, extensionsRequired: webp ? ["EXT_texture_webp"] : [] } : {}) };
  if (!json.extensionsRequired?.length) delete json.extensionsRequired;
  return writeGlb({ json, bin });
}
