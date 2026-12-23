"use client";

import { photoColours, type PhotoColour } from "@pi/domain/design-photo";

/** A photo as the Studio keeps it for this visit: a small preview and its colours. Neither is sent or saved. */
export type Photo = { name: string; preview: string; colours: PhotoColour[] };
export const PHOTO_BYTES = 30_000_000;
const NOT_READ = "This picture could not be opened here. Use a JPG, PNG or WebP file.";

/** Reads a photo on this device. A small copy is drawn, so location and other data in the file are never looked at. */
export async function readPhoto(file: File): Promise<Photo> {
  if (file.size > PHOTO_BYTES) throw new Error("This picture is over 30 MB. Choose a smaller one.");
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(NOT_READ); });
  const draw = (most: number) => {
    const k = Math.min(1, most / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement("canvas"), pen = (canvas.width = Math.max(1, Math.round(bitmap.width * k)), canvas.height = Math.max(1, Math.round(bitmap.height * k)), canvas.getContext("2d"));
    if (!pen) throw new Error(NOT_READ);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { canvas, pen };
  };
  const small = draw(96), preview = draw(240).canvas.toDataURL("image/jpeg", 0.8);
  bitmap.close();
  return { name: file.name.slice(0, 80), preview, colours: photoColours(small.pen.getImageData(0, 0, small.canvas.width, small.canvas.height).data, small.canvas.width, small.canvas.height) };
}
