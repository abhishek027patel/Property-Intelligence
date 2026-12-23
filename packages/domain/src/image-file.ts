/**
 * Pictures people upload (studio-3d-plan phase 4): read from their own bytes, and written again with only what is needed
 * to show them. What a camera adds goes: place, time, phone, owner, previews, comments, and anything after the picture's
 * end (motion photos, hidden files). The dots themselves are not touched. Bytes in, bytes out; it never throws.
 */
export type ImageType = "image/jpeg" | "image/png" | "image/webp";
export type CleanImage = { bytes: Uint8Array; type: ImageType; width: number; height: number };
/** Enough for any phone. More could be a small file that fills the memory of whoever opens it. */
export const IMAGE_LIMITS = { side: 12_000, dots: 60_000_000, bytes: 10_000_000 } as const;

const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
/** The kind of a file from its first bytes, whatever its name or sender says. */
export function fileKind(b: Uint8Array): ImageType | "application/pdf" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && text(b, 0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (b.length > 12 && text(b, 0, 4) === "RIFF" && text(b, 8, 4) === "WEBP") return "image/webp";
  // Readers accept a few bytes before the mark.
  if (text(b, 0, Math.min(1024, b.length)).includes("%PDF-")) return "application/pdf";
  return null;
}

export type MediaKind = ImageType | "application/pdf" | "image/heic" | "video/mp4" | "video/quicktime";
const HEIC = ["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"], VIDEO = /^(isom|iso[2-9]|mp4[12]|avc1|dash|M4V |M4VH|M4VP|3gp\w|3g2\w|MSNV)$/;
/** As fileKind(), with the photos and videos phones make. The first 1,024 bytes are enough. */
export function mediaKind(b: Uint8Array): MediaKind | null {
  const box = b.length >= 12 ? text(b, 4, 4) : "", brand = text(b, 8, 4);
  if (box === "ftyp") return HEIC.includes(brand) ? "image/heic" : brand === "qt  " ? "video/quicktime" : VIDEO.test(brand) ? "video/mp4" : null;
  // Older QuickTime files start with their contents.
  if (["moov", "mdat", "wide", "free", "skip"].includes(box)) return "video/quicktime";
  return fileKind(b);
}
/** Whether a file is what was announced. Phones mix up photo formats, and video formats, with each other; never a photo with something else. */
export function sameFamily(real: MediaKind | null, said: string): boolean {
  const family = (t: string) => (t === "application/pdf" ? t : t.split("/")[0]);
  return real !== null && family(real) === family(said);
}

class Broken extends Error {}
const broken = (): never => { throw new Broken(); };
function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Which way up the camera was held, 1 to 8, from a JPEG's EXIF part; 1 when it does not say. */
function orientationOf(exif: Uint8Array): number {
  const t = exif.subarray(6), v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  if (t.length < 14) return 1;
  const little = v.getUint16(0) === 0x4949, at = v.getUint32(4, little);
  if (at + 2 > t.length) return 1;
  const n = v.getUint16(at, little);
  for (let i = 0; i < n; i++) {
    const e = at + 2 + i * 12;
    if (e + 12 > t.length) return 1;
    if (v.getUint16(e, little) === 0x0112) { const o = v.getUint16(e + 8, little); return o >= 1 && o <= 8 ? o : 1; }
  }
  return 1;
}
const orientationPart = (o: number) => Uint8Array.from([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0]);

function jpeg(b: Uint8Array): Omit<CleanImage, "type"> {
  const keep: Uint8Array[] = [];
  let at = 2, width = 0, height = 0, turned = 1, scans = 0;
  for (;;) {
    if (b[at] !== 0xff) broken();
    while (b[at + 1] === 0xff) at++;
    const mark = b[at + 1] ?? broken();
    if (mark === 0xd9) break;
    if (mark === 0x01 || (mark >= 0xd0 && mark <= 0xd7)) { at += 2; continue; }
    const length = at + 4 <= b.length ? (b[at + 2]! << 8) | b[at + 3]! : 0, end = at + 2 + length;
    if (length < 2 || end > b.length) broken();
    const body = b.subarray(at + 4, end), frame = mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark);
    if (frame) {
      if (width || body.length < 6) broken();
      height = (body[1]! << 8) | body[2]!; width = (body[3]! << 8) | body[4]!;
    }
    if (mark === 0xe1 && text(body, 0, 6) === "Exif\0\0") turned = orientationOf(body);
    // Kept: the picture's own tables, its colour profile, and Adobe's note on how colours are stored.
    const plain = mark === 0xe0 ? text(body, 0, 5) === "JFIF\0" && body[12] === 0 && body[13] === 0 : mark === 0xe2 ? text(body, 0, 12) === "ICC_PROFILE\0" : mark === 0xee ? text(body, 0, 5) === "Adobe" : frame || [0xc4, 0xcc, 0xdb, 0xdd, 0xda].includes(mark);
    if (plain) keep.push(b.subarray(at, end));
    at = end;
    if (mark !== 0xda) continue;
    if (!width) broken();
    scans++;
    const from = at;
    while (at + 1 < b.length && !(b[at] === 0xff && b[at + 1] !== 0 && b[at + 1] !== 0xff && !(b[at + 1]! >= 0xd0 && b[at + 1]! <= 0xd7))) at++;
    if (at + 1 >= b.length) broken();
    keep.push(b.subarray(from, at));
  }
  if (!scans) broken();
  return { bytes: join([b.subarray(0, 2), ...(turned === 1 ? [] : [orientationPart(turned)]), ...keep, Uint8Array.from([0xff, 0xd9])]), width, height };
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const PNG_KEEP = ["IHDR", "PLTE", "tRNS", "IDAT", "IEND", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT"];
function png(b: Uint8Array): Omit<CleanImage, "type"> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), keep = [b.subarray(0, 8)];
  let at = 8, width = 0, height = 0, dots = false;
  for (;;) {
    if (at + 12 > b.length) broken();
    const length = v.getUint32(at), kind = text(b, at + 4, 4), end = at + 12 + length;
    if (end > b.length || crc32(b.subarray(at + 4, end - 4)) !== v.getUint32(end - 4) || (at === 8) !== (kind === "IHDR")) broken();
    if (kind === "IHDR") { if (length !== 13) broken(); width = v.getUint32(at + 8); height = v.getUint32(at + 12); }
    dots ||= kind === "IDAT";
    if (PNG_KEEP.includes(kind)) keep.push(b.subarray(at, end));
    at = end;
    if (kind === "IEND") break;
  }
  if (!dots) broken();
  return { bytes: join(keep), width, height };
}

function webp(b: Uint8Array): Omit<CleanImage, "type"> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), all = 8 + v.getUint32(4, true), keep: Uint8Array[] = [];
  if (all > b.length + 1) broken();
  let width = 0, height = 0;
  for (let at = 12; at + 8 <= Math.min(all, b.length); ) {
    const kind = text(b, at, 4), length = v.getUint32(at + 4, true), end = at + 8 + length, next = end + (length % 2);
    if (end > b.length) broken();
    if (kind === "ANIM" || kind === "ANMF") broken();
    if (kind === "VP8X" && length >= 10) {
      const c = b.slice(at, end);
      // No longer says that place, time or notes follow.
      c[8] = c[8]! & ~0x0c;
      keep.push(c);
    } else if (["VP8 ", "VP8L", "ALPH", "ICCP"].includes(kind)) {
      keep.push(b.subarray(at, end), new Uint8Array(length % 2));
      if (kind === "VP8 " && length >= 10) { width = v.getUint16(at + 14, true) & 0x3fff; height = v.getUint16(at + 16, true) & 0x3fff; }
      if (kind === "VP8L" && length >= 5) { const x = v.getUint32(at + 9, true); width = (x & 0x3fff) + 1; height = ((x >>> 14) & 0x3fff) + 1; }
    }
    at = next;
  }
  if (!width) broken();
  const body = join(keep), head = new Uint8Array(12);
  head.set(b.subarray(0, 12)); new DataView(head.buffer).setUint32(4, body.length + 4, true);
  return { bytes: join([head, body]), width, height };
}

/** The picture with only what shows it, or why it cannot be used. */
export function cleanImage(b: Uint8Array): CleanImage | { problem: string } {
  const type = fileKind(b);
  if (!type || type === "application/pdf") return { problem: "This is not a JPG, PNG or WebP picture." };
  if (b.length > IMAGE_LIMITS.bytes) return { problem: "The picture is over 10 MB." };
  try {
    const c = { ...(type === "image/jpeg" ? jpeg(b) : type === "image/png" ? png(b) : webp(b)), type };
    if (!c.width || !c.height || Math.max(c.width, c.height) > IMAGE_LIMITS.side || c.width * c.height > IMAGE_LIMITS.dots) return { problem: "The picture is too large. Use one under 60 megapixels." };
    return c;
  } catch {
    return { problem: "The picture is damaged or was cut off." };
  }
}
