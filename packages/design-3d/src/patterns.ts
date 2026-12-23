/**
 * Floors, tiles, stone and wood worked out dot by dot from a finish (studio-3d-plan phase 2): colours, tile size and
 * joints come from the design, so any combination can be drawn and nothing is downloaded. Every picture repeats without
 * a seam. Plain numbers: no React and no three.js.
 */
import { finishKind, type fullFinish } from "@pi/domain/design-surfaces";

export type FullFinish = ReturnType<typeof fullFinish>;
/** size: dots along one side. colour: RGBA. height: how far each dot stands out, for joints and grain. width and depth: the real size of the picture in metres. */
export type Picture = { size: number; colour: Uint8Array; height: Uint8Array; width: number; depth: number };

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mod = (a: number, b: number) => ((a % b) + b) % b;
function hash(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Soft noise from 0 to 1 that repeats after px and py steps. */
function noise(x: number, y: number, px: number, py: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const x0 = mod(ix, px), x1 = mod(ix + 1, px), y0 = mod(iy, py), y1 = mod(iy + 1, py);
  const a = hash(x0, y0, seed), b = hash(x1, y0, seed), c = hash(x0, y1, seed), d = hash(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** One dot: how light (1: as the colour is), how much of the second colour, how much joint (0 to 1), and its height. */
type Dot = { light: number; second: number; joint: number; high: number };

/** Wood along x: long soft bands, fine pores. All in mm; `id` gives each plank its own piece. */
function wood(along: number, across: number, id: number): number {
  const o = id * 917.3, warp = noise(along / 420 + o, across / 90 + o, 4096, 4096, 3) * 34;
  const bands = 0.5 + 0.5 * Math.sin((across + warp) / 5.2 + o), pores = noise(along / 55 + o, across / 1.7 + o, 65536, 65536, 7);
  return bands * 0.45 + pores * 0.35 + noise(along / 260 + o, across / 22 + o, 4096, 4096, 11) * 0.2;
}
const plank = (grain: number, id: number): number => 0.83 + grain * 0.22 + (hash(Math.round(id * 1e4), 5) - 0.5) * 0.16;

/** Repeats of the pattern in one picture, in mm, and the dot at a place. `px` is the size of a dot in mm: joints are never thinner than one. */
function pattern(f: FullFinish): { w: number; h: number; at: (x: number, y: number, px: number) => Dot } {
  const s = f.sizeMm, kind = finishKind(f.finishId)?.pattern ?? "PLAIN";
  const joint = (edge: number, px: number, mm = 1.5) => { const g = Math.max(mm, px * 0.6); return 1 - smooth(g * 0.6, g * 1.5, edge); };
  switch (kind) {
    case "PLANK": {
      const rows = 10, length = Math.max(900, s * 10), H = rows * s;
      return { w: length, h: H, at: (x, y, px) => {
        const row = mod(Math.floor(y / s), rows), off = hash(row, 1) * length, along = mod(x + off, length), across = mod(y, s), j = joint(Math.min(across, s - across, along, length - along), px, 0.8), grain = wood(along, across, row + 1);
        return { light: plank(grain, row + 1), second: 0, joint: j * 0.75, high: 0.75 + grain * 0.25 - j * 0.7 };
      } };
    }
    case "HERRINGBONE": {
      // Blocks k times as long as wide, turned 45 degrees to the wall.
      const k = 5, r2 = Math.SQRT2, W = r2 * 10 * s, H = r2 * k * 2 * s;
      return { w: W, h: H, at: (x, y, px) => {
        const u = (x + y) / r2 / s, v = (x - y) / r2 / s, i = Math.floor(u), j = Math.floor(v), m = mod(i - j, 2 * k), flat = m < k;
        const along = flat ? m + (u - i) : 2 * k - 1 - m + (v - j), across = flat ? v - j : u - i, a = flat ? i - m : i, b = flat ? j : j - (2 * k - 1 - m);
        const X = Math.round(mod(((a + b) / r2) * s, W) * 10) % Math.round(W * 10), Y = Math.round(mod(((a - b) / r2) * s, H) * 10) % Math.round(H * 10), id = hash(X, Y, flat ? 1 : 2) * 50;
        const t = joint(Math.min(across, 1 - across, along, k - along) * s, px, 0.6), grain = wood(along * s, across * s, id);
        return { light: plank(grain, id) + (flat ? 0.03 : -0.03), second: 0, joint: t * 0.7, high: 0.8 + grain * 0.2 - t * 0.6 };
      } };
    }
    case "GRID": case "MOSAIC": {
      const n = kind === "MOSAIC" ? 16 : 4;
      return { w: n * s, h: n * s, at: (x, y, px) => {
        const i = mod(Math.floor(x / s), n), j = mod(Math.floor(y / s), n), a = mod(x, s), b = mod(y, s), t = joint(Math.min(a, s - a, b, s - b), px, kind === "MOSAIC" ? 1 : 1.5), r = hash(i, j, 3);
        return { light: 1 + (r - 0.5) * (kind === "MOSAIC" ? 0.16 : 0.045) + (noise((x / s) * 8, (y / s) * 8, n * 8, n * 8, 5) - 0.5) * 0.035, second: kind === "MOSAIC" ? hash(i, j, 9) ** 1.6 : 0, joint: t, high: 1 - t };
      } };
    }
    case "METRO": {
      const h = s / 2, n = 4, rows = 8;
      return { w: n * s, h: rows * h, at: (x, y, px) => {
        const j = mod(Math.floor(y / h), rows), X = x + (j % 2) * h, i = mod(Math.floor(X / s), n), a = mod(X, s), b = mod(y, h), e = Math.min(a, s - a, b, h - b), t = joint(e, px);
        return { light: 1 + (hash(i, j, 4) - 0.5) * 0.09, second: 0, joint: t, high: smooth(0, Math.max(6, px * 3), e) * 0.9 + 0.1 - t * 0.1 };
      } };
    }
    case "HEXAGON": {
      const n = 6, rows = 6, dy = s * 0.8660254;
      return { w: n * s, h: rows * dy, at: (x, y, px) => {
        let best = { e: -1e9, i: 0, j: 0 };
        for (let j = Math.floor(y / dy) - 1; j <= Math.floor(y / dy) + 2; j++) {
          const off = mod(j, 2) * 0.5, i = Math.round(x / s - off), dx = Math.abs(x - (i + off) * s), d = Math.abs(y - j * dy), e = s / 2 - Math.max(dx, dx / 2 + d * 0.8660254);
          if (e > best.e) best = { e, i: mod(i, n), j: mod(j, rows) };
        }
        const t = joint(best.e, px);
        return { light: 1 + (hash(best.i, best.j, 6) - 0.5) * 0.06, second: ACCENTS.has(best.i * 10 + best.j) ? 1 : 0, joint: t, high: 1 - t };
      } };
    }
    case "SCALE": {
      const r = s / 2, n = 8, rows = 16;
      return { w: n * s, h: rows * r, at: (x, y, px) => {
        // The row whose tops reach this height; below its curve you see the row behind.
        const j = Math.ceil(y / r), off = mod(j, 2) * r, i = Math.round((x - off) / s), d = Math.hypot(x - off - i * s, y - j * r), front = d <= r, back = mod(j - 1, 2) * r;
        const id = front ? hash(mod(i, n), mod(j, rows), 8) : hash(mod(Math.round((x - back) / s), n), mod(j - 1, rows), 8), t = joint(Math.abs(d - r), px, 1.2);
        return { light: 0.94 + id * 0.12, second: smooth(0.3, 1, id) * 0.8, joint: t, high: 1 - t };
      } };
    }
    case "ENCAUSTIC": {
      const n = 4;
      return { w: n * s, h: n * s, at: (x, y, px) => {
        const u = (mod(x, s) / s) * 2 - 1, v = (mod(y, s) / s) * 2 - 1, soft = Math.max(0.02, (px / s) * 2), a = Math.atan2(v, u), r = Math.hypot(u, v), c = Math.hypot(1 - Math.abs(u), 1 - Math.abs(v));
        const petal = Math.max(0.66 * Math.abs(Math.cos(2 * a)) ** 5, 0.4 * Math.abs(Math.sin(2 * a)) ** 5) + 0.05, star = 1 - smooth(petal - soft, petal + soft, r), hole = 1 - smooth(0.05, 0.05 + soft, r);
        const ring = smooth(0.42 - soft, 0.42 + soft, c) * (1 - smooth(0.64 - soft, 0.64 + soft, c)), dot = 1 - smooth(0.14 - soft, 0.14 + soft, c), e = Math.min(1 - Math.abs(u), 1 - Math.abs(v)) * (s / 2), t = joint(e, px, 0.8) * 0.6;
        return { light: 1 + (noise((x / s) * 10, (y / s) * 10, n * 10, n * 10, 13) - 0.5) * 0.07, second: Math.min(1, Math.max(star - hole, ring, dot)), joint: t, high: 1 - t * 0.6 };
      } };
    }
    case "TERRAZZO": {
      const n = 44, cell = 16, W = n * cell;
      return { w: W, h: W, at: (x, y, px) => {
        const ci = Math.floor(x / cell), cj = Math.floor(y / cell);
        let chip = 0, light = 1, second = 0;
        for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
          const a = mod(i, n), b = mod(j, n), k = hash(a, b, 31);
          if (k < 0.25) continue;
          const dx = x - (i + 0.2 + hash(a, b, 32) * 0.6) * cell, dy = y - (j + 0.2 + hash(a, b, 33) * 0.6) * cell, t = Math.atan2(dy, dx), r = cell * (0.16 + 0.42 * hash(a, b, 34) ** 2) * (0.9 + 0.12 * Math.cos(2 * t + k * 9) + 0.1 * Math.cos(5 * t + k * 20));
          const on = 1 - smooth(r - px * 0.7, r + px * 0.7, Math.hypot(dx, dy));
          if (on > chip) { chip = on; second = hash(a, b, 35); light = 0.8 + hash(a, b, 36) * 0.35; }
        }
        // Chips are the second colour, the third colour, or dark.
        return { light: 1 + (light - 1) * chip, second: second < 0.5 ? chip : 0, joint: second >= 0.5 && second < 0.85 ? chip : 0, high: 1 };
      } };
    }
    case "MARBLE": {
      const n = 2, W = n * s;
      return { w: W, h: W, at: (x, y, px) => {
        const i = mod(Math.floor(x / s), n), j = mod(Math.floor(y / s), n), a = mod(x, s), b = mod(y, s), o = hash(i, j, 41) * 300, X = a / 260 + o, Y = b / 260 + o;
        // Veins run one way across a slab, bent by slow noise and frayed by quick noise.
        const bend = noise(X * 0.9, Y * 0.9, 4096, 4096, 42) * 5 + noise(X * 3.4, Y * 3.4, 4096, 4096, 43) * 1.1 + noise(X * 11, Y * 11, 4096, 4096, 48) * 0.28;
        const vein = (turn: number, f1: number, thin: number) => 1 - smooth(0, thin, Math.abs(Math.sin((X * Math.cos(turn) + Y * Math.sin(turn)) * f1 + bend)));
        const v = Math.min(1, vein(0.5, 0.9, 0.07) * 0.9 + vein(0.75, 2.1, 0.045) * 0.4 + vein(0.5, 0.9, 0.5) * 0.12) * smooth(0.25, 0.7, noise(X * 0.8, Y * 0.8, 4096, 4096, 46)), t = joint(Math.min(a, s - a, b, s - b), px, 0.8);
        return { light: 0.975 + noise(X * 1.1, Y * 1.1, 4096, 4096, 47) * 0.05, second: v * 0.85, joint: t, high: 1 - t };
      } };
    }
    case "SLAB": {
      const L = s * 1.5, n = 2, rows = 4;
      return { w: n * L, h: rows * s, at: (x, y, px) => {
        const j = mod(Math.floor(y / s), rows), X = x + (j % 2) * L * 0.5, i = mod(Math.floor(X / L), n), a = mod(X, L), b = mod(y, s), t = joint(Math.min(a, L - a, b, s - b), px, 2.5), W = n * L, H = rows * s;
        const grain = noise(x / 3, y / 3, Math.round(W / 3), Math.round(H / 3), 51), cloud = noise((x / W) * 9, (y / H) * 9, 9, 9, 52);
        return { light: 0.9 + grain * 0.1 + cloud * 0.08 + (hash(i, j, 53) - 0.5) * 0.08, second: cloud * 0.5, joint: t, high: 0.85 + grain * 0.15 - t * 0.8 };
      } };
    }
    case "LEDGE": {
      const h = s / 2, rows = 12, n = 4, L = s * 3.2;
      return { w: n * L, h: rows * h, at: (x, y, px) => {
        const j = mod(Math.floor(y / h), rows), b = mod(y, h), cut = (k: number) => (k + 0.5 * hash(mod(k, n), j, 61)) * L, k0 = Math.floor(x / L), k = x < cut(k0) ? k0 - 1 : k0, a = x - cut(k), e = Math.min(a, cut(k + 1) - x, b, h - b), id = hash(mod(k, n), j, 62), t = joint(e, px, 2);
        const rough = noise(x / 14, y / 7, Math.round((n * L) / 14), Math.round((rows * h) / 7), 63);
        return { light: 0.78 + id * 0.36 + rough * 0.14, second: hash(mod(k, n), j, 64) * 0.7, joint: t, high: (0.3 + id * 0.5 + rough * 0.2) * (1 - t) };
      } };
    }
    default: return { w: 1000, h: 1000, at: () => ({ light: 1, second: 0, joint: 0, high: 1 }) };
  }
}

/** The hexagons in the second colour, spread out. */
const ACCENTS = new Set([0, 32, 54]);
/** Whether a finish needs a picture at all; paint is one colour. */
export const hasPattern = (f: FullFinish) => (finishKind(f.finishId)?.pattern ?? "PLAIN") !== "PLAIN";

/** The real size of one picture in metres, without drawing it. */
export const pictureSize = (f: FullFinish) => { const { w, h } = pattern(f); return { width: w / 1000, depth: h / 1000 }; };

export function drawFinish(f: FullFinish, size = 512): Picture {
  const { w, h, at } = pattern(f), colour = new Uint8Array(size * size * 4), height = new Uint8Array(size * size), [a, b, c] = f.colours.map(rgb) as [Rgb, Rgb, Rgb], px = Math.max(w, h) / size;
  for (let j = 0, n = 0; j < size; j++) for (let i = 0; i < size; i++, n++) {
    const d = at(((i + 0.5) / size) * w, ((j + 0.5) / size) * h, px);
    for (let k = 0; k < 3; k++) { const face = (a[k]! + (b[k]! - a[k]!) * d.second) * d.light; colour[n * 4 + k] = Math.max(0, Math.min(255, face + (c[k]! - face) * d.joint)); }
    colour[n * 4 + 3] = 255;
    height[n] = Math.max(0, Math.min(255, d.high * 255));
  }
  return { size, colour, height, width: w / 1000, depth: h / 1000 };
}

/** Wood grain or woven cloth in greys, laid over an item's own colour. */
export function drawTexture(kind: "wood" | "fabric", size = 256): Picture {
  const colour = new Uint8Array(size * size * 4), height = new Uint8Array(size * size), w = kind === "wood" ? 900 : 60;
  for (let j = 0, n = 0; j < size; j++) for (let i = 0; i < size; i++, n++) {
    let v: number;
    // Turned back on itself, so that the grain meets at the edges.
    if (kind === "wood") { const x = (i / size) * 900, y = (j / size) * 300, k = smooth(0.8, 1, j / size); v = 0.87 + (wood(x < 450 ? x : 900 - x, y, 1) * (1 - k) + wood(x < 450 ? x : 900 - x, y - 300, 1) * k) * 0.15; }
    else { const t = 12, u = (i / size) * t * 2 * Math.PI, z = (j / size) * t * 2 * Math.PI, over = Math.sin(u / 2) * Math.sin(z / 2) > 0; v = 0.86 + 0.12 * Math.abs(over ? Math.sin(u / 2) : Math.sin(z / 2)) + (hash(i, j, 71) - 0.5) * 0.05; }
    const p = Math.max(0, Math.min(255, v * 255));
    colour.set([p, p, p, 255], n * 4);
    height[n] = p;
  }
  return { size, colour, height, width: w / 1000, depth: (kind === "wood" ? 300 : 60) / 1000 };
}
