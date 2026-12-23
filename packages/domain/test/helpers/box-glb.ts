import { writeGlb, type Gltf } from "../../src/glb.ts";

/** A synthetic box as a GLB, in metres, standing on the floor. `edit` changes the file's description before it is written. */
export function boxGlb(w: number, h: number, d: number, edit: (json: Gltf) => void = () => undefined, at: [number, number, number] = [0, 0, 0]): Uint8Array {
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [];
  for (const axis of [0, 1, 2]) for (const side of [-1, 1]) {
    const first = P.length / 3, [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [number, number];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const p = [0, 0, 0], n = [0, 0, 0];
      p[axis] = side; p[u] = a; p[v] = b; n[axis] = side;
      P.push((p[0]! * w) / 2 + at[0], ((p[1]! + 1) * h) / 2 + at[1], (p[2]! * d) / 2 + at[2]); N.push(...n); U.push((a + 1) / 2, (b + 1) / 2);
    }
    I.push(...(side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => i + first));
  }
  const parts = [new Uint8Array(Float32Array.from(P).buffer), new Uint8Array(Float32Array.from(N).buffer), new Uint8Array(Float32Array.from(U).buffer), new Uint8Array(Uint16Array.from(I).buffer)], bin = new Uint8Array(parts.reduce((s, b) => s + b.byteLength, 0));
  let offset = 0;
  const bufferViews = parts.map((b) => { bin.set(b, offset); const v = { buffer: 0, byteOffset: offset, byteLength: b.byteLength }; offset += b.byteLength; return v; });
  const json: Gltf = {
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }], materials: [{ name: "cloth" }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 24, type: "VEC3" }, { bufferView: 1, componentType: 5126, count: 24, type: "VEC3" }, { bufferView: 2, componentType: 5126, count: 24, type: "VEC2" }, { bufferView: 3, componentType: 5123, count: 36, type: "SCALAR" }],
    bufferViews, buffers: [{ byteLength: bin.byteLength }],
  };
  edit(json);
  return writeGlb({ json, bin });
}
