import { partCount, partSize, UPLOAD_PART_BYTES } from "@pi/domain/mobile";

/** Byte range [start, end) of one part (1-based), as the API numbers them. */
export function partRange(sizeBytes: number, partNumber: number): [number, number] {
  const size = partSize(sizeBytes, partNumber);
  if (size === null) throw new Error(`No part ${partNumber} in a file of ${sizeBytes} bytes`);
  const start = (partNumber - 1) * UPLOAD_PART_BYTES;
  return [start, start + size];
}

export const allParts = (sizeBytes: number) => Array.from({ length: partCount(sizeBytes) }, (_, i) => i + 1);

export const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
