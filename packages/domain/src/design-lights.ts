/**
 * Lights in a design (SSOT 137.3 lighting design, 137.11 LightingPoint; studio-3d-plan phase 2): where a light hangs,
 * what kind it is, how warm and how bright. They show how a room could look in the evening. They are not an electrical
 * plan: wiring, load, switches and wet-area rules are an electrician's, and every design with lights says so.
 */
import { footprint, openingLine, ROTATIONS, wallLine, WALLS, type DesignData, type DesignItem, type DesignRoom, type LightFixture, type LightPoint } from "./design.ts";

export const FIXTURES: Record<LightFixture, { name: string; plural: string; kind: LightPoint["kind"]; kelvin: number; brightness: number }> = {
  DOWNLIGHT: { name: "downlight", plural: "downlights", kind: "AMBIENT", kelvin: 3000, brightness: 0.7 },
  PENDANT: { name: "pendant light", plural: "pendant lights", kind: "TASK", kelvin: 2700, brightness: 0.7 },
  STRIP: { name: "ceiling strip light", plural: "ceiling strip lights", kind: "AMBIENT", kelvin: 3000, brightness: 0.6 },
  WALL: { name: "wall light", plural: "wall lights", kind: "ACCENT", kelvin: 2700, brightness: 0.5 },
  FLOOR_LAMP: { name: "floor lamp", plural: "floor lamps", kind: "ACCENT", kelvin: 2700, brightness: 0.6 },
};
export const LIGHT_LIMITS = { perRoom: 24, all: 200, kelvinMin: 2200, kelvinMax: 6500 } as const;
export const LIGHT_NOTE = "Lights show how rooms could look. This is not an electrical plan: a licensed electrician decides wiring, load, switches and what is allowed near water.";

const USUAL_CEILING = 2900;
export const kelvinName = (k: number) => (k <= 3200 ? "warm" : k <= 4500 ? "neutral" : "cool");
export const lightsIn = (data: Pick<DesignData, "lights">, room: Pick<DesignRoom, "id">): LightPoint[] => (data.lights ?? []).filter((l) => l.roomId === room.id);

/** "6 downlights, warm 2,700 K" for each kind in a room. */
export function lightsText(lights: readonly LightPoint[]): string[] {
  const by = new Map<string, LightPoint[]>();
  for (const l of lights) { const k = `${l.fixture}|${l.kelvin}`; by.set(k, [...(by.get(k) ?? []), l]); }
  return [...by.values()].map((g) => { const f = FIXTURES[g[0]!.fixture], k = g[0]!.kelvin; return `${g.length} ${g.length === 1 ? f.name : f.plural}, ${kelvinName(k)} ${k.toLocaleString("en-IN")} K`; });
}

/** What is wrong with a light, in plain words, or null. */
export function lightProblem(l: LightPoint, room: DesignRoom): string | null {
  if (!Object.hasOwn(FIXTURES, l.fixture)) return `${room.name} has an unknown light.`;
  if (![l.x, l.y].every(Number.isFinite) || l.x < room.x || l.x > room.x + room.width || l.y < room.y || l.y > room.y + room.depth) return `A light in ${room.name} is outside the room.`;
  if (!(l.heightMm >= 0 && l.heightMm <= (room.ceilingHeight ?? 10_000))) return `A light in ${room.name} is above the ceiling.`;
  if (!(l.kelvin >= LIGHT_LIMITS.kelvinMin && l.kelvin <= LIGHT_LIMITS.kelvinMax)) return `A light in ${room.name} needs a colour between ${LIGHT_LIMITS.kelvinMin} and ${LIGHT_LIMITS.kelvinMax} K.`;
  if (!(l.brightness >= 0 && l.brightness <= 1)) return `A light in ${room.name} needs a brightness between 0 and 1.`;
  return null;
}

/* ---------- Where lights go ---------- */

export type NewLights = { fixture: LightFixture; count?: number; kelvin?: number; brightness?: number; /** Hang or stand it at this item. */ at?: DesignItem };
type Spot = { x: number; y: number; heightMm: number };

/** Usual number of downlights: one for every 3 m² or so. */
export const usualDownlights = (r: Pick<DesignRoom, "width" | "depth">) => Math.min(12, Math.max(1, Math.round((r.width * r.depth) / 3_000_000)));

/** An even grid that follows the room's shape and has exactly `n` places. */
function grid(r: DesignRoom, n: number): { x: number; y: number }[] {
  const across = r.width >= r.depth, long = across ? r.width : r.depth, short = across ? r.depth : r.width;
  const rows = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * short) / long))));
  const out: { x: number; y: number }[] = [];
  for (let i = 0, left = n; i < rows; i++) {
    const here = Math.ceil(left / (rows - i));
    left -= here;
    for (let j = 0; j < here; j++) { const a = Math.round((long * (j + 0.5)) / here), b = Math.round((short * (i + 0.5)) / rows); out.push(across ? { x: r.x + a, y: r.y + b } : { x: r.x + b, y: r.y + a }); }
  }
  return out;
}

/** Free places for one kind of light, best first; fewer than asked when there is no space. */
export function lightSpots(data: DesignData, r: DesignRoom, n: NewLights): Spot[] {
  const top = r.ceilingHeight ?? USUAL_CEILING, mid = { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.depth / 2) }, at = n.at && footprint(n.at);
  if (n.fixture === "STRIP") return [{ ...mid, heightMm: top - 120 }];
  if (n.fixture === "DOWNLIGHT") return grid(r, Math.min(LIGHT_LIMITS.perRoom, n.count ?? usualDownlights(r))).map((p) => ({ ...p, heightMm: top }));
  if (n.fixture === "PENDANT") {
    const count = Math.min(6, n.count ?? 1);
    if (!at) return grid(r, count).map((p) => ({ ...p, heightMm: Math.max(top - 700, Math.min(2100, top)) }));
    const along = at.w >= at.h, low = Math.min(top, n.at!.height > 1000 ? top - 600 : n.at!.height + 800);
    return Array.from({ length: count }, (_, i) => { const f = (i + 0.5) / count; return { x: Math.round(at.x + at.w * (along ? f : 0.5)), y: Math.round(at.y + at.h * (along ? 0.5 : f)), heightMm: low }; });
  }
  const items = data.items.filter((i) => i.roomId === r.id && i.type !== "RUG").map((i) => ({ ...footprint(i), tall: i.height > 1500 }));
  const holes = data.openings.flatMap((o) => { const x = data.rooms.find((y) => y.id === o.roomId); return x ? [{ ...openingLine(o, x), door: o.kind !== "WINDOW" }] : []; });
  if (n.fixture === "WALL") {
    const count = Math.min(6, n.count ?? 2), off = 60;
    const lines = WALLS.map((w) => ({ w, ...wallLine(r, w) }));
    const free = (l: (typeof lines)[number], a: number) => !holes.some((h) => h.across === l.across && Math.abs(h.at - l.at) <= 1 && a > h.from - 150 && a < h.to + 150)
      && !items.some((i) => i.tall && (l.across === "x" ? a > i.x - 50 && a < i.x + i.w + 50 && Math.min(Math.abs(i.y - l.at), Math.abs(i.y + i.h - l.at)) < 200 : a > i.y - 50 && a < i.y + i.h + 50 && Math.min(Math.abs(i.x - l.at), Math.abs(i.x + i.w - l.at)) < 200));
    const spot = (l: (typeof lines)[number], a: number): Spot => { const inward = l.w === "N" || l.w === "W" ? off : -off; return { x: Math.round(l.across === "x" ? a : l.at + inward), y: Math.round(l.across === "x" ? l.at + inward : a), heightMm: Math.min(1700, top - 300) }; };
    if (at) {
      // Either side of it, on the wall behind it.
      const back = lines.find((l) => l.w === (["N", "E", "S", "W"] as const)[ROTATIONS.indexOf(n.at!.rotation)])!, a = back.across === "x" ? [at.x - 200, at.x + at.w + 200] : [at.y - 200, at.y + at.h + 200];
      return a.filter((x) => x > back.from + 80 && x < back.to - 80 && free(back, x)).slice(0, count).map((x) => spot(back, x));
    }
    const tries = lines.sort((p, q) => q.to - q.from - (p.to - p.from)).map((l) => Array.from({ length: count }, (_, i) => l.from + ((l.to - l.from) * (i + 0.5)) / count).filter((a) => free(l, a)).map((a) => spot(l, a)));
    return tries.find((t) => t.length === count) ?? tries.sort((p, q) => q.length - p.length)[0] ?? [];
  }
  // A floor lamp stands in a free 350 mm square: by the seat it is for, or in a corner, clear of doors.
  const size = 350, half = size / 2, taken = (data.lights ?? []).filter((l) => l.fixture === "FLOOR_LAMP");
  const here = data.items.filter((i) => i.roomId === r.id), seat = n.at ?? [/^SOFA/, /^ARMCHAIR/, /^BED/].flatMap((re) => here.find((i) => re.test(i.type)) ?? [])[0];
  const s = seat && footprint(seat), aim = s ? { x: s.x + s.w / 2, y: s.y + s.h / 2 } : { x: r.x, y: r.y };
  const spots: { x: number; y: number }[] = [];
  for (let y = r.y + half; y <= r.y + r.depth - half; y += 50) for (let x = r.x + half; x <= r.x + r.width - half; x += 50) {
    const edge = Math.min(x - r.x, r.x + r.width - x, y - r.y, r.y + r.depth - y) < 500, hits = items.some((i) => x + half > i.x && x - half < i.x + i.w && y + half > i.y && y - half < i.y + i.h);
    const door = holes.some((h) => h.door && (h.across === "x" ? x + half > h.from && x - half < h.to && Math.abs(y - h.at) < 900 : y + half > h.from && y - half < h.to && Math.abs(x - h.at) < 900));
    if (edge && !hits && !door && !taken.some((t) => Math.hypot(t.x - x, t.y - y) < 600)) spots.push({ x, y });
  }
  spots.sort((a, b) => Math.hypot(a.x - aim.x, a.y - aim.y) - Math.hypot(b.x - aim.x, b.y - aim.y));
  const out: Spot[] = [];
  for (const p of spots) if (out.length < Math.min(4, n.count ?? 1) && !out.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 600)) out.push({ x: Math.round(p.x), y: Math.round(p.y), heightMm: Math.min(1500, top - 200) });
  return out;
}

/* ---------- Time of day: how to look at a design, not part of it ---------- */

export const TIMES = ["DAY", "EVENING", "NIGHT"] as const;
export type TimeOfDay = (typeof TIMES)[number];
/** "Show it at night", "how does it look in the evening?". Null when the text asks for a change to the design. */
export function timeIn(text: string): TimeOfDay | null {
  const t = text.trim();
  if (t.length > 80 || !/\b(show|see|view|look|looks|switch|turn it|go to)\b|^(at |in the )?(night|evening|day)( ?(time|light))?[.!?]*$/i.test(t) || /\b(add|remove|put|make|change|lights?|lamps?|for the night)\b/i.test(t)) return null;
  return /\b(night|dark)\b/i.test(t) ? "NIGHT" : /\b(evening|sunset|dusk)\b/i.test(t) ? "EVENING" : /\b(day( ?(time|light))?|morning|afternoon)\b/i.test(t) ? "DAY" : null;
}
