/**
 * Colours from a customer's photo (studio-3d-plan 4a, 4b). The photo is read on the customer's own device and never sent
 * or kept: these functions get its dots and give back colours. No AI. They see colours and where in the picture they are,
 * not what things are, so the page shows what was read before anything changes, and says so.
 *
 * Photos are for style only, never for sizes (SSOT 137.6).
 */
import type { ProductAsk } from "./design-products.ts";
import { readProductAsk } from "./design-products.ts";
import { itemTypesIn } from "./design-requests.ts";
import { paletteFor } from "./design-style.ts";
import { COLOURS, coloursIn, WET_ROOMS, WOODS } from "./design-surfaces.ts";
import { roomTypesIn } from "./design-words.ts";
import type { DesignData, DesignPatchOp, StylePalette } from "./design.ts";

/** One colour of a photo. Shares are parts of 1: of the whole picture, and of its top, bottom, middle and edge. */
export type PhotoColour = { hex: string; share: number; top: number; bottom: number; middle: number; edge: number };
type Lab = [number, number, number];

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
function lab(r: number, g: number, b: number): Lab {
  const [R, G, B] = [toLinear(r / 255), toLinear(g / 255), toLinear(b / 255)], f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const labOf = (hex: string) => lab(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]));
const gap = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const strong = (c: Lab) => Math.hypot(c[1], c[2]);

/** The main colours of a picture, largest first. px is RGBA; a small copy (about 96 dots wide) is enough. The same picture always gives the same colours. */
export function photoColours(px: Uint8ClampedArray, width: number, height: number, most = 8): PhotoColour[] {
  type Dot = { rgb: [number, number, number]; lab: Lab; x: number; y: number };
  const dots: Dot[] = [];
  for (let i = 0; i < width * height; i++) {
    const [r, g, b, a] = [px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!, px[i * 4 + 3]!];
    if (a > 127) dots.push({ rgb: [r, g, b], lab: lab(r, g, b), x: ((i % width) + 0.5) / width, y: (Math.floor(i / width) + 0.5) / height });
  }
  if (!dots.length) return [];
  // Start from the usual colour, then always the one that is furthest from those chosen; no chance involved.
  const mean = [0, 1, 2].map((k) => dots.reduce((s, d) => s + d.lab[k]!, 0) / dots.length) as Lab;
  let centres: Lab[] = [dots.reduce((best, d) => (gap(d.lab, mean) < gap(best.lab, mean) ? d : best)).lab];
  const far = dots.map((d) => gap(d.lab, centres[0]!));
  while (centres.length < most) {
    let n = 0;
    far.forEach((v, i) => { if (v > far[n]!) n = i; });
    if (far[n]! < 64) break;
    const c = dots[n]!.lab;
    centres.push(c);
    dots.forEach((d, i) => { far[i] = Math.min(far[i]!, gap(d.lab, c)); });
  }
  const at = new Int32Array(dots.length);
  for (let round = 0; round < 12; round++) {
    dots.forEach((d, i) => { let best = 0; centres.forEach((c, n) => { if (gap(d.lab, c) < gap(d.lab, centres[best]!)) best = n; }); at[i] = best; });
    const sums = centres.map(() => [0, 0, 0, 0]);
    dots.forEach((d, i) => { const s = sums[at[i]!]!; s[0]! += d.lab[0]; s[1]! += d.lab[1]; s[2]! += d.lab[2]; s[3]!++; });
    centres = centres.map((c, n) => { const s = sums[n]!; return s[3] ? [s[0]! / s[3], s[1]! / s[3], s[2]! / s[3]] : c; });
  }
  // Light and shade on one thing are one colour: join neighbours, the larger first.
  const groups = centres.map((c, n) => ({ c, n: [n], size: at.reduce((s, v) => s + Number(v === n), 0) })).filter((g) => g.size).sort((a, b) => b.size - a.size), joined: typeof groups = [];
  for (const g of groups) { const near = joined.find((j) => gap(j.c, g.c) < 100); if (near) { near.n.push(...g.n); near.size += g.size; } else joined.push(g); }
  const zones = { top: (d: Dot) => d.y < 0.4, bottom: (d: Dot) => d.y > 0.72, middle: (d: Dot) => d.x > 0.25 && d.x < 0.75 && d.y > 0.25 && d.y < 0.75, edge: (d: Dot) => d.x < 0.08 || d.x > 0.92 || d.y < 0.08 || d.y > 0.92 };
  const all = Object.fromEntries(Object.entries(zones).map(([k, f]) => [k, Math.max(1, dots.filter(f).length)])) as Record<keyof typeof zones, number>;
  return joined.sort((a, b) => b.size - a.size).map((g) => {
    const mine = dots.filter((_, i) => g.n.includes(at[i]!)), avg = [0, 1, 2].map((k) => Math.round(mine.reduce((s, d) => s + d.rgb[k]!, 0) / mine.length));
    const part = (k: keyof typeof zones) => mine.filter(zones[k]).length / all[k];
    return { hex: `#${avg.map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase(), share: mine.length / dots.length, top: part("top"), bottom: part("bottom"), middle: part("middle"), edge: part("edge") };
  });
}

/** Colours real wood has: yellow to red-brown, neither pale nor bright. */
const woody = (hex: string) => { const c = labOf(hex), hue = (Math.atan2(c[2], c[1]) * 180) / Math.PI; return hue > 35 && hue < 88 && strong(c) > 11 && strong(c) < 55 && c[0] > 16 && c[0] < 84; };

const REAL_WOODS = WOODS.filter((w) => woody(w.hex)), PAINTS = COLOURS.filter((c) => !WOODS.includes(c) || !woody(c.hex));
/** What people would call a colour: a wood for wood colours, or else the name that looks nearest to the eye. */
export function photoColourName(hex: string): string {
  const mine = labOf(hex);
  return (woody(hex) ? REAL_WOODS : PAINTS).reduce((best, c) => (gap(labOf(c.hex), mine) < gap(labOf(best.hex), mine) ? c : best)).name;
}
export type PhotoLook = { floor: string; walls: string | null; wood: string | null; fabric: string | null };
/** What the colours could be, by where they are: the floor at the bottom, walls at the top, furniture between. Null: none seen. */
export function photoLook(colours: readonly PhotoColour[]): PhotoLook | null {
  if (!colours.length) return null;
  const by = (k: "top" | "bottom" | "middle" | "share", from = colours) => [...from].sort((a, b) => b[k] - a[k])[0];
  const floor = by("bottom")!, walls = by("top", colours.filter((c) => c !== floor)) ?? null, rest = colours.filter((c) => c !== floor && c !== walls && c.share > 0.012);
  const wood = by("share", rest.filter((c) => woody(c.hex))) ?? (woody(floor.hex) ? floor : null);
  const fabric = by("middle", rest.filter((c) => c !== wood)) ?? null;
  return { floor: floor.hex, walls: walls && walls.top > 0.15 ? walls.hex : null, wood: wood?.hex ?? null, fabric: fabric?.hex ?? null };
}
export const LOOK_PARTS = [["floor", "Floor"], ["walls", "Walls"], ["wood", "Wood"], ["fabric", "Fabric"]] as const;
export const lookText = (l: PhotoLook): string => LOOK_PARTS.flatMap(([k, name]) => (l[k] ? [`${photoColourName(l[k]!)} ${name.toLowerCase()}`] : [])).join(", ");

/** The change that gives the home, or only the rooms the message names, the colours of the photo. What the customer chose for a wall stays. */
export function photoStyleOps(data: DesignData, look: PhotoLook, message = ""): { ops: DesignPatchOp[]; summary: string } {
  const s = message.toLowerCase(), named = data.rooms.filter((r) => s.includes(r.name.toLowerCase())), types = named.length ? [] : roomTypesIn(message), some = named.length ? named : data.rooms.filter((r) => types.includes(r.type));
  const paint = (rooms: typeof data.rooms): DesignPatchOp[] => (look.walls ? rooms.map((r) => ({ op: "setSurface", roomId: r.id, part: "walls", finish: { finishId: "paint", colours: [look.walls!] } })) : []);
  if (some.length) return {
    ops: [...paint(some), ...some.map((r): DesignPatchOp => ({ op: "setSurface", roomId: r.id, part: "floor", finish: { finishId: woody(look.floor) ? "wood-plank" : "tile-square", colours: [look.floor] } }))],
    summary: `Floor and walls in ${some.map((r) => r.name).join(", ")} take their colours from your photo: ${photoColourName(look.floor)} floor${look.walls ? `, ${photoColourName(look.walls)} walls` : ""}.`.slice(0, 400),
  };
  const was = paletteFor(data.style), palette: StylePalette = { floor: look.floor, tile: woody(look.floor) ? was.tile : look.floor, wood: look.wood ?? was.wood, fabric: look.fabric ?? was.fabric, stone: was.stone };
  const words = lookText(look), kept = data.rooms.filter((r) => r.surfaces?.floor || r.surfaces?.walls);
  return {
    ops: [{ op: "setStyle", style: { name: "From your photo", notes: `${words.charAt(0).toUpperCase()}${words.slice(1)}.`, palette } }, ...paint(data.rooms.filter((r) => !WET_ROOMS.includes(r.type) && !r.surfaces?.walls))],
    summary: `Took the colours of your photo: ${words}.${kept.length ? ` ${kept.map((r) => r.name).join(", ")} keep${kept.length === 1 ? "s" : ""} the finishes you chose.` : ""}`.slice(0, 400),
  };
}

/** The colour of the thing in the middle of a product photo: what fills the middle but not the edge. */
export function productColour(colours: readonly PhotoColour[]): string | null {
  const first = [...colours].sort((a, b) => b.middle - b.edge - (a.middle - a.edge))[0];
  return first && first.middle > 0.08 ? first.hex : null;
}
/** "Find a sofa like this" with a photo: the search by kind, in the photo's colour unless the message names one. Null: the photo is for style. */
export function photoProductAsk(data: DesignData, message: string, colours: readonly PhotoColour[], selectedId: string | null = null): ProductAsk | { question: string } | null {
  const like = /\b(like|similar|same|match(es|ing)?|this|find|buy|product)\b/i;
  if (!like.test(message) || (!itemTypesIn(message).length && !/\b(products?|furniture)\b/i.test(message))) return null;
  const ask = readProductAsk(data, `Show me real ${message}`, { selectedId }), colour = productColour(colours);
  if (!ask || "question" in ask || coloursIn(message).length || !colour) return ask;
  return { ...ask, searches: ask.searches.map((q) => ({ ...q, colour })) };
}
