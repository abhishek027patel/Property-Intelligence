"use client";

import { checkGlb, MODEL_LIMITS, packGlb, placeGlb, sizeSlack, type ModelQuality, type Picture, type Turn } from "@pi/domain/glb";

type Size = { width: number; depth: number; height: number };

/** Files come in metres, centimetres, millimetres or inches; the product's size says which. 1 when none of them fits. */
export function unitScale(file: Size, product: Size, turn: Turn): number {
  const [w, d] = turn % 180 ? [file.depth, file.width] : [file.width, file.depth];
  return [1, 0.01, 0.001, 0.0254, 100, 1000].find((k) => ([[w, product.width], [d, product.depth], [file.height, product.height]] as const).every(([a, b]) => Math.abs(a * k - b) <= sizeSlack(b) + 1)) ?? 1;
}

const toBlob = (c: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((done) => c.toBlob(done, type, quality));
/** One picture, no larger than `most` dots, as WebP; PNG or JPEG in browsers that cannot write WebP. */
async function smaller(p: Picture, most: number, quality: number): Promise<Picture> {
  const bitmap = await createImageBitmap(new Blob([p.bytes as Uint8Array<ArrayBuffer>], { type: p.type }), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), k = Math.min(1, most / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas"), pen = canvas.getContext("2d");
  canvas.width = Math.max(1, Math.round(bitmap.width * k)); canvas.height = Math.max(1, Math.round(bitmap.height * k));
  if (!pen) throw new Error("This browser cannot prepare pictures.");
  pen.imageSmoothingQuality = "high";
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let blob = await toBlob(canvas, "image/webp", quality);
  if (blob?.type !== "image/webp") {
    const px = pen.getImageData(0, 0, canvas.width, canvas.height).data;
    let clear = false;
    for (let i = 3; i < px.length && !clear; i += 4) clear = px[i]! < 250;
    blob = await toBlob(canvas, clear ? "image/png" : "image/jpeg", quality);
  }
  if (!blob) throw new Error("A picture in the model could not be prepared.");
  return { bytes: new Uint8Array(await blob.arrayBuffer()), type: blob.type };
}

/** The two files the Studio sends: the same shape, placed the Studio's way, with smaller pictures until each is under its limit. */
export async function prepareModel(source: Uint8Array, to: { turn: Turn; scale: number }): Promise<Record<ModelQuality, Uint8Array>> {
  const placed = placeGlb(source, to);
  const make = async (px: number, most: number) => {
    let last = new Uint8Array(0) as Uint8Array;
    for (const [size, quality] of [[px, 0.85], [px, 0.7], [px * 0.75, 0.7], [px * 0.5, 0.65]] as const) {
      last = await packGlb(placed, (p, colour) => smaller(p, size, colour ? quality : Math.min(0.92, quality + 0.07)));
      if (last.byteLength <= most) break;
    }
    return last;
  };
  return { phone: await make(MODEL_LIMITS.phonePx, MODEL_LIMITS.phoneBytes), full: await make(MODEL_LIMITS.fullPx, MODEL_LIMITS.fullBytes) };
}

export { checkGlb };
