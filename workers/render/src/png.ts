import { crc32, deflateSync } from "node:zlib";

/** A PNG file from raw dots: 4 parts per dot (RGBA) or 1 (grey). Enough for our own pictures, so no image library is needed. */
export function png(width: number, height: number, parts: 1 | 4, dots: Uint8Array): Uint8Array {
  const line = width * parts, raw = Buffer.alloc((line + 1) * height);
  for (let y = 0; y < height; y++) raw.set(dots.subarray(y * line, (y + 1) * line), y * (line + 1) + 1);
  const chunk = (name: string, body: Buffer) => { const b = Buffer.concat([Buffer.from(name, "latin1"), body]), out = Buffer.alloc(b.length + 8); out.writeUInt32BE(body.length, 0); b.copy(out, 4); out.writeUInt32BE(crc32(b), b.length + 4); return out; };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = parts === 4 ? 6 : 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 3 })), chunk("IEND", Buffer.alloc(0))]);
}
