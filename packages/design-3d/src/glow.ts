/**
 * How the lights of a room fall on its floor, walls and furniture, worked out once for each corner of each shape instead
 * of for every dot of every picture. So a home can have a hundred lights on a small phone, and light never passes
 * through a wall into the next room. A look, not a lighting calculation: no lux, no safety. Metres; plain numbers.
 */
import type { LightPoint } from "@pi/domain/design";

type V = [number, number, number];
/** down: 0 shines all round, higher is a tighter cone towards the floor. */
export type Source = { at: V; colour: V; power: number; down: number; /** A strip: from `at` to here, `power` for each metre. */ to?: V };
export type RoomLight = { sources: Source[]; /** Light that has bounced around the room. */ around: V };

/** The colour of a lamp by its temperature, brightest part 1. */
export function lampColour(kelvin: number): V {
  const t = kelvin / 100, c = (x: number) => Math.min(1, Math.max(0, x / 255));
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332, g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755, b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  // Eyes get used to warm light, so it looks less orange than it measures.
  return [c(r), c(g), c(b)].map((x) => 0.62 + 0.38 * x ** 1.5) as V;
}

export type Box = { x: number; z: number; w: number; d: number; height: number };

/** No lights chosen: one soft lamp in the middle, so an evening view is never a black room. */
export function roomLight(lights: readonly LightPoint[], room: Box): RoomLight {
  const sources: Source[] = [], M = 0.001;
  const add = (x: number, y: number, z: number, l: { kelvin: number }, power: number, down = 0) => sources.push({ at: [x, y, z], colour: lampColour(l.kelvin), power, down });
  for (const l of lights) {
    const x = l.x * M, y = l.heightMm * M, z = l.y * M;
    if (l.fixture === "DOWNLIGHT") add(x, y - 0.03, z, l, 5 * l.brightness, 3);
    if (l.fixture === "PENDANT") { add(x, y - 0.12, z, l, 3 * l.brightness, 1); add(x, y - 0.05, z, l, 0.8 * l.brightness); }
    if (l.fixture === "WALL") { add(x, y + 0.14, z, l, 0.5 * l.brightness); add(x, y - 0.14, z, l, 0.5 * l.brightness); }
    if (l.fixture === "FLOOR_LAMP") { add(x, y + 0.02, z, l, 0.9 * l.brightness); add(x, y - 0.32, z, l, 0.9 * l.brightness); }
    if (l.fixture === "STRIP") {
      // Around the ceiling, a hand's width from the wall.
      const colour = lampColour(l.kelvin), power = 0.36 * l.brightness, x0 = room.x + 0.1, x1 = room.x + room.w - 0.1, z0 = room.z + 0.1, z1 = room.z + room.d - 0.1;
      const corners: V[] = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
      corners.forEach((at, i) => sources.push({ at, to: corners[(i + 1) % 4]!, colour, power, down: 0 }));
    }
  }
  if (!lights.length) add(room.x + room.w / 2, room.height - 0.25, room.z + room.d / 2, { kelvin: 3200 }, 1.7);
  const area = 2 * (room.w * room.d + (room.w + room.d) * room.height), around: V = [0, 0, 0];
  for (const s of sources) { const all = s.power * (s.to ? Math.hypot(s.to[0] - s.at[0], s.to[2] - s.at[2]) : 1); for (let k = 0; k < 3; k++) around[k]! += (s.colour[k]! * all * 6) / area; }
  return { sources, around };
}

/** The light of a whole strip at once, added up exactly along its length, so it shows no spots. */
function strip(p: V, n: V, a: V, b: V): number {
  const length = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, ux = (b[0] - a[0]) / length, uz = (b[2] - a[2]) / length, x = a[0] - p[0], y = a[1] - p[1], z = a[2] - p[2];
  const s0 = x * ux + z * uz, s1 = s0 + length, px = x - s0 * ux, pz = z - s0 * uz, d2 = px * px + y * y + pz * pz + 0.012, r0 = Math.sqrt(d2 + s0 * s0), r1 = Math.sqrt(d2 + s1 * s1);
  return Math.max(0, (px * n[0] + y * n[1] + pz * n[2]) * (s1 / r1 - s0 / r0) / d2 + (ux * n[0] + uz * n[2]) * (1 / r0 - 1 / r1));
}

/** Light arriving at a point on a surface that faces n. */
export function lightAt(p: V, n: V, room: RoomLight, out: V = [0, 0, 0]): V {
  out[0] = room.around[0]; out[1] = room.around[1]; out[2] = room.around[2];
  for (const s of room.sources) {
    if (s.to) { const e = strip(p, n, s.at, s.to) * s.power; out[0] += s.colour[0] * e; out[1] += s.colour[1] * e; out[2] += s.colour[2] * e; continue; }
    const x = s.at[0] - p[0], y = s.at[1] - p[1], z = s.at[2] - p[2], face = x * n[0] + y * n[1] + z * n[2];
    if (face <= 0) continue;
    const d2 = x * x + y * y + z * z, d = Math.sqrt(d2), e = ((s.power * (s.down ? Math.max(0, y / d) ** s.down : 1)) * face) / (d * (d2 + 0.03));
    out[0] += s.colour[0] * e; out[1] += s.colour[1] * e; out[2] += s.colour[2] * e;
  }
  return out;
}

/** Corners are darker, because less light reaches them. 1 in the open, less near an edge `d` metres away. */
export const corner = (d: number) => 1 - 0.26 * Math.exp(-Math.max(0, d) / 0.28);
