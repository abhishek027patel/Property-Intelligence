import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { cleanImage, crc32, fileKind, mediaKind, sameFamily, type CleanImage } from "../src/image-file.ts";

const bytes = (...p: (string | number[] | Uint8Array)[]) => Uint8Array.from(p.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [...x])));
const seg = (mark: number, body: Uint8Array) => bytes([0xff, mark, (body.length + 2) >> 8, (body.length + 2) & 255], body);
/** Little-endian EXIF: held sideways (6), and a place as text that must go. */
const EXIF = bytes("Exif\0\0", "II", [0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0], "GPS 22.7196N 75.8577E");
const SOF = seg(0xc0, bytes([8, 0, 40, 0, 60, 1, 1, 0x11, 0])), SOS = seg(0xda, bytes([1, 1, 0, 0, 63, 0]));
const jpg = (...extra: Uint8Array[]) => bytes([0xff, 0xd8], ...extra, seg(0xdb, new Uint8Array(65)), SOF, SOS, [1, 2, 0xff, 0, 3, 0xff, 0xd0, 4], [0xff, 0xd9]);
const chunk = (kind: string, body: Uint8Array) => { const d = bytes(kind, body), v = new Uint8Array(4), c = new Uint8Array(4); new DataView(v.buffer).setUint32(0, body.length); new DataView(c.buffer).setUint32(0, crc32(d)); return bytes(v, d, c); };
const png = (w: number, h: number, ...extra: Uint8Array[]) => { const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; return bytes("\x89PNG\r\n\x1a\n", chunk("IHDR", head), ...extra, chunk("IDAT", deflateSync(new Uint8Array(20))), chunk("IEND", new Uint8Array(0))); };
const riff = (...c: [string, Uint8Array][]) => { const body = bytes("WEBP", ...c.flatMap(([k, b]) => { const n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, b.length, true); return [k, n, b, new Uint8Array(b.length % 2)]; })), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, body.length, true); return bytes("RIFF", n, body); };
const ok = (b: Uint8Array): CleanImage => { const c = cleanImage(b); assert.ok("bytes" in c, "problem" in c ? c.problem : ""); return c; };
const says = (b: Uint8Array, text: string) => assert.ok(!Buffer.from(b).toString("latin1").includes(text), text);

test("a JPEG: place, notes, previews and what is hidden after its end go; which way up stays", () => {
  const c = ok(bytes(jpg(seg(0xe0, bytes("JFIF\0", [1, 1, 0, 0, 1, 0, 1, 0, 0])), seg(0xe1, EXIF), seg(0xe1, bytes("http://ns.adobe.com/xap/1.0/\0 Owner Name")), seg(0xe2, bytes("ICC_PROFILE\0", [1, 1, 9])), seg(0xfe, bytes("a comment"))), "HIDDEN VIDEO"));
  assert.deepEqual([c.type, c.width, c.height], ["image/jpeg", 60, 40]);
  for (const t of ["GPS", "Owner", "comment", "HIDDEN"]) says(c.bytes, t);
  const text = Buffer.from(c.bytes).toString("latin1");
  assert.ok(text.includes("ICC_PROFILE") && text.includes("JFIF") && text.includes("Exif"));
  assert.ok(Buffer.from(c.bytes).includes(Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4])), "the dots are untouched");
  assert.deepEqual(ok(c.bytes).bytes, c.bytes, "cleaning twice changes nothing: the way up is still read");
});

test("PNG and WebP keep only what draws them", () => {
  const p = ok(png(30, 20, chunk("tEXt", bytes("Author\0Someone")), chunk("eXIf", EXIF.slice(6)), chunk("sRGB", bytes([0]))));
  assert.deepEqual([p.width, p.height], [30, 20]);
  says(p.bytes, "Someone"); says(p.bytes, "GPS");
  assert.ok(Buffer.from(p.bytes).includes("sRGB"));
  const vp8 = bytes([0, 0, 0, 0x9d, 1, 0x2a, 50, 0, 25, 0, 7]), w = ok(riff(["VP8X", bytes([0x0c, 0, 0, 0, 49, 0, 0, 24, 0, 0])], ["VP8 ", vp8], ["EXIF", EXIF], ["XMP ", bytes("Owner")]));
  assert.deepEqual([w.width, w.height, w.bytes[20]], [50, 25, 0]);
  says(w.bytes, "GPS"); says(w.bytes, "Owner");
  assert.equal(new DataView(w.bytes.buffer).getUint32(4, true), w.bytes.length - 8);
  assert.deepEqual(ok(w.bytes).bytes, w.bytes);
});

test("what is not a picture, is damaged or would fill the memory is refused, never a crash", () => {
  const no = (b: Uint8Array, re: RegExp) => { const c = cleanImage(b); assert.ok("problem" in c && re.test(c.problem), JSON.stringify(c)); };
  no(bytes("<html><script>alert(1)</script>"), /not a JPG/); no(bytes("%PDF-1.4"), /not a JPG/); no(new Uint8Array(0), /not a JPG/);
  no(jpg().slice(0, -8), /cut off/); no(png(10, 10).slice(0, -9), /cut off/); no(png(50_000, 50_000), /too large/);
  no(riff(["ANIM", new Uint8Array(6)], ["VP8 ", new Uint8Array(12)]), /damaged/);
  for (const good of [jpg(seg(0xe1, EXIF)), png(9, 9), riff(["VP8 ", bytes([0, 0, 0, 0x9d, 1, 0x2a, 50, 0, 25, 0])])]) for (let i = 0; i < good.length; i++) { const b = good.slice(); b[i] = b[i]! ^ 0xff; assert.ok(typeof cleanImage(b) === "object"); cleanImage(good.slice(0, i)); }
});

test("kinds are read from the file, not its name", () => {
  assert.deepEqual([fileKind(jpg()), fileKind(png(1, 1)), fileKind(riff(["VP8 ", new Uint8Array(4)])), fileKind(bytes("\n%PDF-1.7")), fileKind(bytes("MZ"))], ["image/jpeg", "image/png", "image/webp", "application/pdf", null]);
});

test("photos and videos from phones are recognised by their first bytes", () => {
  const box = (brand: string, name = "ftyp") => bytes(`\0\0\0\x18${name}${brand}\0\0\0\0`);
  assert.deepEqual([box("heic"), box("qt  "), box("isom"), box("mp42"), box("3gp4"), box("xxxx", "moov"), box("avif"), jpg(), bytes("MZ")].map(mediaKind), ["image/heic", "video/quicktime", "video/mp4", "video/mp4", "video/mp4", "video/quicktime", null, "image/jpeg", null]);
  assert.deepEqual([sameFamily("image/heic", "image/jpeg"), sameFamily("video/quicktime", "video/mp4"), sameFamily("application/pdf", "image/jpeg"), sameFamily("video/mp4", "image/heic"), sameFamily(null, "image/jpeg")], [true, true, false, false, false]);
});
