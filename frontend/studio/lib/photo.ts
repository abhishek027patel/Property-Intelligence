"use client";

import { photoColours, type PhotoColour } from "@pi/domain/design-photo";

/** A photo as the Studio keeps it for this visit: a small preview and its colours. Neither is sent or saved. */
export type Photo = { name: string; preview: string; colours: PhotoColour[] };
export const PHOTO_BYTES = 30_000_000;
const NOT_READ = "This picture could not be opened here. Use a JPG, PNG or WebP file.";

/** Decodes a picture and draws copies of it, so location and other data in the file are never looked at or kept. */
async function decode(file: File) {
  if (file.size > PHOTO_BYTES) throw new Error("This picture is over 30 MB. Choose a smaller one.");
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(NOT_READ); });
  const draw = (most: number) => {
    const k = Math.min(1, most / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement("canvas"), pen = (canvas.width = Math.max(1, Math.round(bitmap.width * k)), canvas.height = Math.max(1, Math.round(bitmap.height * k)), canvas.getContext("2d"));
    if (!pen) throw new Error(NOT_READ);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { canvas, pen };
  };
  return { draw, close: () => bitmap.close() };
}
/** Reads a photo on this device. */
export async function readPhoto(file: File): Promise<Photo> {
  const { draw, close } = await decode(file), small = draw(96), preview = draw(240).canvas.toDataURL("image/jpeg", 0.8);
  close();
  return { name: file.name.slice(0, 80), preview, colours: photoColours(small.pen.getImageData(0, 0, small.canvas.width, small.canvas.height).data, small.canvas.width, small.canvas.height) };
}

/** A photo to keep: turned the right way up and smaller, as a JPEG. The server cleans and checks what it gets again. */
export async function photoCopy(file: File): Promise<Blob> {
  const { draw, close } = await decode(file), { canvas } = draw(2400);
  close();
  const copy = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!copy) throw new Error(NOT_READ);
  return copy;
}

export type PlanPicture = { url: string; width: number; height: number };
/** A floor plan to draw over: sharp enough to read its sizes, small enough for a phone. Release the url when done. */
export async function planPicture(file: File): Promise<PlanPicture> {
  const { draw, close } = await decode(file), { canvas } = draw(2400);
  close();
  const copy = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!copy) throw new Error(NOT_READ);
  return { url: URL.createObjectURL(copy), width: canvas.width, height: canvas.height };
}
