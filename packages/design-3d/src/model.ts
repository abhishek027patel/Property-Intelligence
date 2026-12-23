/**
 * A catalogue product's 3D file (@pi/domain/glb) as three.js shapes. Read with our own small reader, because the usual
 * loader fetches its pictures from blob addresses, which the Studio's security policy refuses. A picture is decoded from
 * its bytes in memory, so nothing but the file itself is asked for.
 */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Matrix4, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Texture } from "three";
import { placedShapes, readAccessor, readGlb, type Glb } from "@pi/domain/glb";
import { recolour } from "./recolour.ts";

export type ModelPart = { geometry: BufferGeometry; material: MeshStandardMaterial; glass: boolean };
export type Model = { parts: ModelPart[]; dispose: () => void };
/** The colour a part of the model takes, #RRGGBB; null keeps the model as it is. */
export type Tint = { part: string; colour: string } | null;
type Ref = { index: number; extensions?: Record<string, unknown> };

async function pictureOf(glb: Glb, ref: Ref, colour: boolean, tint: string | null): Promise<Texture | null> {
  const t = glb.json.textures?.[ref.index], source = t?.extensions?.EXT_texture_webp?.source ?? t?.source, image = source === undefined ? undefined : glb.json.images?.[source], view = image?.bufferView === undefined ? undefined : glb.json.bufferViews?.[image.bufferView];
  if (!view) return null;
  const bitmap = await createImageBitmap(new Blob([glb.bin.slice(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)], { type: image!.mimeType }), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  let drawn: ImageBitmap | HTMLCanvasElement = bitmap;
  if (tint) {
    const canvas = document.createElement("canvas"), pen = (canvas.width = bitmap.width, canvas.height = bitmap.height, canvas.getContext("2d"));
    if (pen) { pen.drawImage(bitmap, 0, 0); const px = pen.getImageData(0, 0, canvas.width, canvas.height); recolour(px.data, [1, 3, 5].map((i) => parseInt(tint.slice(i, i + 2), 16)) as [number, number, number]); pen.putImageData(px, 0, 0); bitmap.close(); drawn = canvas; }
  }
  const out = new Texture(drawn);
  if (colour) out.colorSpace = SRGBColorSpace;
  out.flipY = false; out.wrapS = out.wrapT = RepeatWrapping; out.magFilter = LinearFilter; out.minFilter = LinearMipmapLinearFilter; out.generateMipmaps = true; out.anisotropy = 4;
  const move = ref.extensions?.KHR_texture_transform as { offset?: [number, number]; scale?: [number, number]; rotation?: number } | undefined;
  if (move) { out.offset.fromArray(move.offset ?? [0, 0]); out.repeat.fromArray(move.scale ?? [1, 1]); out.rotation = move.rotation ?? 0; }
  out.needsUpdate = true;
  return out;
}

/** Throws when the file cannot be read; the plain shape is shown then. */
export async function readModel(bytes: Uint8Array, tint: Tint): Promise<Model> {
  const glb = readGlb(bytes), textures: Texture[] = [], parts: ModelPart[] = [];
  const dispose = () => { for (const p of parts) { p.geometry.dispose(); p.material.dispose(); } for (const t of textures) t.dispose(); };
  try {
    const materials = await Promise.all((glb.json.materials?.length ? glb.json.materials : [{}]).map(async (m) => {
      const pbr = m.pbrMetallicRoughness ?? {}, own = tint && m.name === tint.part ? tint.colour : null, get = async (ref: Ref | undefined, colour: boolean) => { const t = ref ? await pictureOf(glb, ref, colour, colour ? own : null) : null; if (t) textures.push(t); return t; };
      const [map, shine, bumps] = [await get(pbr.baseColorTexture, true), await get(pbr.metallicRoughnessTexture, false), await get(m.normalTexture, false)];
      const f = pbr.baseColorFactor ?? [1, 1, 1, 1], colour = own ? (map ? new Color("#FFFFFF") : new Color(own)) : new Color(f[0] ?? 1, f[1] ?? 1, f[2] ?? 1);
      const out = new MeshStandardMaterial({ color: colour, metalness: pbr.metallicFactor ?? 1, roughness: pbr.roughnessFactor ?? 1, ...(map ? { map } : {}), ...(shine ? { metalnessMap: shine, roughnessMap: shine } : {}), ...(bumps ? { normalMap: bumps } : {}) });
      if (bumps && m.normalTexture?.scale !== undefined) out.normalScale.setScalar(m.normalTexture.scale);
      if (m.doubleSided) out.side = DoubleSide;
      if (m.alphaMode === "MASK") out.alphaTest = m.alphaCutoff ?? 0.5;
      if (m.alphaMode === "BLEND") { out.transparent = true; out.opacity = f[3] ?? 1; out.depthWrite = false; }
      return { out, glass: m.alphaMode === "BLEND" };
    }));
    for (const { primitive: p, matrix } of placedShapes(glb.json)) {
      if (p.attributes.POSITION === undefined) continue;
      const g = new BufferGeometry(), at = new Matrix4().fromArray(matrix), put = (name: string, k: string) => { const i = p.attributes[k]; if (i === undefined) return; const a = readAccessor(glb, i); g.setAttribute(name, new BufferAttribute(Float32Array.from(a.values), a.parts)); };
      put("position", "POSITION"); put("normal", "NORMAL"); put("uv", "TEXCOORD_0");
      const count = g.getAttribute("position").count, order = p.indices === undefined ? Uint32Array.from({ length: count }, (_, i) => i) : Uint32Array.from(readAccessor(glb, p.indices).values);
      // Mirrored shapes turn inside out unless their triangles are turned round too.
      if (at.determinant() < 0) for (let i = 0; i + 2 < order.length; i += 3) { const a = order[i]!; order[i] = order[i + 1]!; order[i + 1] = a; }
      g.setIndex(new BufferAttribute(order, 1));
      if (!g.getAttribute("normal")) g.computeVertexNormals();
      g.applyMatrix4(at);
      const m = materials[p.material ?? 0] ?? materials[0]!;
      parts.push({ geometry: g, material: m.out, glass: m.glass });
    }
    return { parts, dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}
