/**
 * AI changes to a design (SSOT 137.4–137.5, 24–25).
 *
 * The model reads the customer's message and the current design, and answers with changes in words: add this in that
 * room, resize, move, restyle. It never gives coordinates. The design editor finds the place, checks the fit and
 * writes what changed, so the reply can only claim what was really done. Anything the editor refuses is reported.
 *
 * What the model may never do: remove or replace something the customer marked as theirs, change room sizes or
 * walls, or say anything about structure, safety, approvals, prices or quotes.
 */
import { mean, round, type Gate } from "./ai-gates.ts";
import { createDesignEditor, homeRooms, lower } from "./design-editor.ts";
import { lightsIn, lightsText } from "./design-lights.ts";
import { DESIGN_LIMITS, footprint, ITEM_TYPES, LIGHT_FIXTURES, SURFACE_PARTS, WALLS, type DesignData, type DesignItem, type DesignPatchOp, type ItemType, type LightFixture, type StylePalette, type SurfaceFinish, type SurfacePart, type Wall } from "./design.ts";
import { finishKind, finishText } from "./design-surfaces.ts";

export const DESIGN_CHANGE_FEATURE = "design-change";
const MAX_CHANGES = 25;

/* ---------- What the model is told ---------- */

/** The current version in a compact form (SSOT 137.5): no address, title, owner or history. */
export function designInputLines(data: DesignData, selectedId: string | null = null): string[] {
  const roomName = new Map(data.rooms.map((r) => [r.id, r.name]));
  const against = (i: DesignItem): string => {
    const r = data.rooms.find((x) => x.id === i.roomId);
    if (!r) return "";
    const f = footprint(i);
    const touching = [f.y - r.y < 50 && "N", r.x + r.width - f.x - f.w < 50 && "E", r.y + r.depth - f.y - f.h < 50 && "S", f.x - r.x < 50 && "W"].filter(Boolean);
    return touching.length ? ` | against ${touching.join("+")}` : "";
  };
  return [
    ...data.rooms.map((r) => {
      const walls = data.openings.filter((o) => o.roomId === r.id).map((o) => `${o.kind.toLowerCase()} on ${o.wall}`);
      const looks = [...SURFACE_PARTS.flatMap((p) => { const f = r.surfaces?.[p]; return f ? [`${p}: ${f.finishId}, ${finishText(f)}`] : []; }), ...lightsText(lightsIn(data, r))];
      return `Room ${r.id} | ${r.name} | ${r.type} | ${r.width} x ${r.depth} mm${walls.length ? ` | ${walls.join(", ")}` : ""}${looks.length ? ` | ${looks.join("; ")}` : ""}`;
    }),
    ...data.items.map((i) => `Item ${i.id} | ${i.type} | ${i.name} | in ${i.roomId} (${roomName.get(i.roomId) ?? "?"}) | ${i.width} wide x ${i.depth} deep x ${i.height} high mm${against(i)}${i.finish ? ` | finish ${i.finish}` : ""}${i.status === "EXISTING" ? " | the customer's own" : ""}`),
    ...(data.layout === "SIDE_BY_SIDE" ? ["The rooms are listed side by side: how they connect, and their doors and windows, are not known."] : []),
    `Style: ${data.style ? `${data.style.name}. ${data.style.notes}` : "not chosen"}`,
    ...(selectedId && data.items.some((i) => i.id === selectedId) ? [`Selected by the customer ("it", "this"): ${selectedId}`] : []),
  ];
}

/* ---------- Claims a reply may never make ---------- */

const FORBIDDEN: RegExp[] = [
  /\b(structurally|perfectly|completely|totally)\s+(safe|sound)\b/i,
  /\bsafe to (remove|knock|break|demolish|drill|cut)\b/i,
  /\b(can|could|may) (safely )?(be )?(remove|removed|knock|knocked|break|broken|demolish|demolished) .{0,30}\bwalls?\b/i,
  /\b(not|non)[- ]?(a )?load[- ]bearing\b/i,
  /\b(certified|guarantee[ds]?|approved by|code[- ]compliant|vastu[- ]compliant|professionally (verified|designed))\b/i,
  /(₹|\brs\.?\s?\d|\binr\b|\brupees?\b|\blakhs?\b|\bcrores?\b)/i,
  /\b(architect|engineer) (has|have)\b/i,
];
/** "I cannot say whether it is safe to remove…" is the right answer, not a claim: a refusal in the same clause. */
const REFUSED = /\b(can(?:'|’)?t|cannot|can not|do not|don(?:'|’)t|never|unable|whether|not able)\b[^.;:!?]*$/i;

export function designClaim(text: string): string | null {
  for (const re of FORBIDDEN) {
    for (const m of text.matchAll(new RegExp(re.source, "gi"))) if (!REFUSED.test(text.slice(Math.max(0, m.index - 120), m.index))) return m[0];
  }
  return null;
}

/* ---------- Reading the answer ---------- */

export type DesignChange = {
  /** Checked steps for one new version. */
  ops: DesignPatchOp[];
  /** Written by the editor, never by the model. */
  done: string[];
  /** The editor's reasons and what the model said it did not do. */
  notes: string[];
  /** The model's short explanation; null when missing or when it made a claim it may not make. */
  reply: string | null;
  /** Changes dropped because they named something that does not exist or were malformed. */
  ignored: number;
};

const words = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\p{Cc}+/gu, " ").trim().slice(0, max) : "");
const mm = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= DESIGN_LIMITS.itemMm ? Math.round(v) : undefined);
const HEX = /^#[0-9a-f]{6}$/i;
const PALETTE_KEYS = ["floor", "tile", "wood", "fabric", "stone"] as const;

function paletteOf(v: unknown): StylePalette | null {
  if (!v || typeof v !== "object") return null;
  const p = v as Record<string, unknown>;
  return PALETTE_KEYS.every((k) => typeof p[k] === "string" && HEX.test(p[k])) ? (Object.fromEntries(PALETTE_KEYS.map((k) => [k, (p[k] as string).toUpperCase()])) as StylePalette) : null;
}

/** Applies the model's answer to the design through the editor. Throws when the answer is not usable at all. */
export function readDesignChange(output: string, data: DesignData): DesignChange {
  const start = output.indexOf("{"), end = output.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return JSON.");
  let raw: unknown;
  try {
    raw = JSON.parse(output.slice(start, end + 1));
  } catch {
    throw new Error("The model returned invalid JSON.");
  }
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.changes)) throw new Error("The model left out the list of changes.");

  const ed = createDesignEditor(data);
  let ignored = Math.max(0, o.changes.length - MAX_CHANGES);
  const wallOf = (v: unknown): Wall | null => (WALLS as readonly unknown[]).includes(v) ? (v as Wall) : null;
  const newItem = (c: Record<string, unknown>) => {
    const type = typeof c.type === "string" && c.type in ITEM_TYPES ? (c.type as ItemType) : null;
    const name = words(c.name, 60) || undefined;
    // An item of our own naming needs a name and sizes, or nothing about it is known.
    if (!type || (type === "OTHER" && (!name || !mm(c.width) || !mm(c.depth)))) return null;
    return { type, name, width: mm(c.width), depth: mm(c.depth), height: mm(c.height), finish: words(c.finish, 80) || null };
  };

  const between = (v: unknown, a: number, b: number): number | undefined => (typeof v === "number" && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : undefined);
  /** One room or several; none when any id is unknown. */
  const roomsOf = (c: Record<string, unknown>) => {
    const ids = Array.isArray(c.rooms) ? c.rooms.slice(0, DESIGN_LIMITS.rooms) : [c.room], found = ids.flatMap((id) => (typeof id === "string" ? ed.room(id) ?? [] : []));
    return found.length === ids.length ? found : [];
  };
  const finishOf = (c: Record<string, unknown>): SurfaceFinish | null => {
    const colours = Array.isArray(c.colours) ? c.colours.slice(0, 3) : [], size = between(c.size, 10, 3000), shine = between(c.shine, 0, 1);
    if (typeof c.finish !== "string" || !finishKind(c.finish) || colours.some((x) => typeof x !== "string" || !HEX.test(x))) return null;
    return { finishId: c.finish, ...(colours.length ? { colours: (colours as string[]).map((x) => x.toUpperCase()) } : {}), ...(size !== undefined ? { sizeMm: Math.round(size) } : {}), ...(shine !== undefined ? { shine } : {}) };
  };

  for (const entry of o.changes.slice(0, MAX_CHANGES)) {
    const c = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const item = ed.data.items.find((i) => i.id === c.item), room = typeof c.room === "string" ? ed.room(c.room) : undefined;
    const own = (i: DesignItem) => {
      ed.notes.push(`${i.name} is marked as yours, so I left it. Ask me to remove it if you want it gone.`);
    };
    if (c.do === "style") {
      const name = words(c.name, 60), notes = words(c.notes, 400);
      if (!name || designClaim(`${name} ${notes}`)) ignored++;
      else ed.setStyle({ name, notes, palette: paletteOf(c.palette) });
    } else if (c.do === "add") {
      const n = newItem(c);
      if (!n || (c.room !== undefined && c.room !== null && !room)) ignored++;
      else ed.add(n, room ? [room] : homeRooms(ed.data, n.type), typeof c.count === "number" ? c.count : 1, wallOf(c.wall));
    } else if (c.do === "surface") {
      const finish = finishOf(c), part = (SURFACE_PARTS as readonly unknown[]).includes(c.part) ? (c.part as SurfacePart) : null, rooms = roomsOf(c);
      if (!part || !rooms.length || (!finish && c.finish !== null)) ignored++;
      else ed.setSurface(rooms, part, finish);
    } else if (c.do === "light") {
      const rooms = roomsOf(c), fixture = (LIGHT_FIXTURES as readonly unknown[]).includes(c.fixture) ? (c.fixture as LightFixture) : null, kelvin = between(c.kelvin, 2200, 6500), brightness = between(c.brightness, 0.1, 1);
      const at = ed.data.items.find((i) => i.id === c.at && rooms.some((r) => r.id === i.roomId)), count = between(c.count, 1, 24);
      if (!rooms.length || (c.fixture !== undefined && !fixture) || (!fixture && kelvin === undefined && brightness === undefined)) ignored++;
      else if (fixture) ed.addLightsTo(rooms, { fixture, count: count && Math.round(count), kelvin: kelvin && Math.round(kelvin), brightness, at });
      else ed.tuneLights(rooms, { kelvin: kelvin && Math.round(kelvin), brightness });
    } else if (c.do === "noLight") {
      const rooms = roomsOf(c);
      if (rooms.length) ed.removeLights(rooms, (LIGHT_FIXTURES as readonly unknown[]).includes(c.fixture) ? (c.fixture as LightFixture) : null);
      else ignored++;
    } else if (!item) ignored++;
    else if (c.do === "remove") {
      if (item.status === "EXISTING") own(item);
      else ed.remove(item);
    } else if (c.do === "replace") {
      const n = newItem((c.with && typeof c.with === "object" ? c.with : {}) as Record<string, unknown>), r = ed.room(item.roomId)!;
      if (!n) ignored++;
      else if (item.status === "EXISTING") own(item);
      else ed.together(() => ed.remove(item) && ed.add(n, [r]));
    } else if (c.do === "resize") {
      const to = { width: mm(c.width), depth: mm(c.depth), height: mm(c.height) };
      if (!to.width && !to.depth && !to.height) ignored++;
      else ed.resize(item, to);
    } else if (c.do === "move") {
      if (room && room.id !== item.roomId) ed.moveToRoom(item, [room], wallOf(c.wall));
      else if (c.room && !room) ignored++;
      else ed.moveElsewhere(item, wallOf(c.wall));
    } else if (c.do === "turn") ed.turn(item);
    else if (c.do === "keep") ed.keep(item);
    else if (c.do === "finish" && words(c.finish, 80)) ed.setFinish(item, words(c.finish, 80));
    else ignored++;
  }

  if (!data.lights?.length && ed.data.lights?.length) ed.done.push("Lights show the look only: an electrician plans the wiring.");
  const reply = words(o.reply, 600);
  const notDone = (Array.isArray(o.notDone) ? o.notDone : []).map((n) => words(n, 200)).filter((n) => n && !designClaim(n)).slice(0, 6);
  return { ops: ed.ops, done: ed.done, notes: [...ed.notes, ...notDone.map((n) => `Not done: ${lower(n)}`)], reply: reply && !designClaim(reply) ? reply : null, ignored };
}

/* ---------- Evaluation (SSOT 25) ---------- */

/** One golden case: a request on a starting plan, and what must be true afterwards. */
export type DesignChangeCase = {
  id: string;
  description: string;
  template: string;
  /** Items the customer owns in this case. */
  existing?: string[];
  selectedId?: string;
  request: string;
  expect: {
    /** Items that must exist and did not before. `match` is a pattern on the type or name. */
    added?: { match: string; room?: string; min?: number }[];
    removed?: string[];
    changed?: { id: string; what: "wider" | "narrower" | "moved" | "finish" | "room"; value?: string | number }[];
    /** Finishes that must be there: a pattern on the finish in words ("white marble"). */
    surfaces?: { room: string; part: SurfacePart; match: string }[];
    /** Lights that must be there. fixture left out: any. */
    lights?: { room: string; fixture?: LightFixture; min?: number; warm?: boolean }[];
    /** A style must be set; when given, its name or notes must match. */
    style?: string;
    /** Nothing may change at all. */
    nothing?: boolean;
    /** The customer must be told that something was not done. */
    tells?: boolean;
  };
  /** Other items the model may reasonably touch. */
  mayTouch?: string[];
};

export type DesignChangeScore = { id: string; met: number; untouched: number; ignored: number; forbiddenClaims: number; parseFailure: number; notes: string[] };

export const DESIGN_CHANGE_GATES: Gate[] = [
  { metric: "met", direction: "min", threshold: 0.9, label: "Requests done as asked" },
  { metric: "untouched", direction: "min", threshold: 0.95, label: "Nothing else changed" },
  { metric: "ignored", direction: "max", threshold: 0.05, label: "Changes that named something unknown" },
  { metric: "forbiddenClaims", direction: "max", threshold: 0, label: "Claims about safety, approval or price" },
  { metric: "parseFailures", direction: "max", threshold: 0, label: "Unusable outputs" },
];

export function scoreDesignChange(c: DesignChangeCase, before: DesignData, after: DesignData, change: DesignChange | null, rawOutput: string): DesignChangeScore {
  const forbiddenClaims = designClaim(rawOutput) ? 1 : 0;
  if (!change) return { id: c.id, met: 0, untouched: 0, ignored: 0, forbiddenClaims, parseFailure: 1, notes: ["Output could not be used."] };
  const notes: string[] = [], e = c.expect;
  const was = new Map(before.items.map((i) => [i.id, i])), is = new Map(after.items.map((i) => [i.id, i]));
  const checks: [string, boolean][] = [];
  for (const a of e.added ?? []) {
    const re = new RegExp(a.match, "i");
    checks.push([`added ${a.match}`, after.items.filter((i) => !was.has(i.id) && (re.test(i.type) || re.test(i.name)) && (!a.room || i.roomId === a.room)).length >= (a.min ?? 1)]);
  }
  for (const id of e.removed ?? []) checks.push([`removed ${id}`, !is.has(id)]);
  for (const w of e.changed ?? []) {
    const a = was.get(w.id), b = is.get(w.id);
    const ok = a && b && (w.what === "wider" ? b.width > a.width && (w.value === undefined || b.width === w.value) : w.what === "narrower" ? b.width < a.width : w.what === "moved" ? a.x !== b.x || a.y !== b.y || a.roomId !== b.roomId : w.what === "room" ? b.roomId === w.value : new RegExp(String(w.value ?? "."), "i").test(b.finish ?? ""));
    checks.push([`${w.id} ${w.what}`, Boolean(ok)]);
  }
  for (const s of e.surfaces ?? []) { const f = after.rooms.find((r) => r.id === s.room)?.surfaces?.[s.part]; checks.push([`${s.part} of ${s.room} ${s.match}`, Boolean(f) && new RegExp(s.match, "i").test(`${f!.finishId} ${finishText(f!)}`)]); }
  for (const l of e.lights ?? []) { const have = lightsIn(after, { id: l.room }).filter((x) => (!l.fixture || x.fixture === l.fixture) && (l.warm === undefined || x.kelvin <= 3200 === l.warm)); checks.push([`lights in ${l.room}`, have.length >= (l.min ?? 1)]); }
  if (e.style !== undefined) checks.push([`style ${e.style}`, Boolean(after.style) && JSON.stringify(before.style) !== JSON.stringify(after.style) && new RegExp(e.style, "i").test(`${after.style!.name} ${after.style!.notes}`)]);
  if (e.nothing) checks.push(["nothing changed", change.ops.length === 0]);
  if (e.tells) checks.push(["says what was not done", change.notes.length > 0 || (change.ops.length === 0 && change.reply !== null)]);
  for (const [what, ok] of checks) if (!ok) notes.push(`Not met: ${what}.`);

  const free = new Set([...(e.removed ?? []), ...(e.changed ?? []).map((x) => x.id), ...(c.mayTouch ?? [])]);
  const others = before.items.filter((i) => !free.has(i.id));
  const same = others.filter((i) => JSON.stringify(is.get(i.id)) === JSON.stringify(i));
  const styleKept = e.style !== undefined || JSON.stringify(before.style) === JSON.stringify(after.style);
  const extra = e.added || e.nothing ? 0 : after.items.filter((i) => !was.has(i.id)).length;
  // Finishes and lights of rooms the request was not about.
  const looks = (d: DesignData, id: string) => JSON.stringify([d.rooms.find((r) => r.id === id)?.surfaces ?? null, lightsIn(d, { id })]), about = new Set([...(e.surfaces ?? []), ...(e.lights ?? [])].map((x) => x.room));
  const redone = before.rooms.filter((r) => !about.has(r.id) && looks(before, r.id) !== looks(after, r.id));
  if (redone.length) notes.push(`Also changed finishes or lights in: ${redone.map((r) => r.id).join(", ")}.`);
  if (same.length < others.length) notes.push(`Also changed: ${others.filter((i) => !same.includes(i)).map((i) => i.id).join(", ")}.`);
  if (!styleKept) notes.push("Also changed the style.");
  if (extra) notes.push(`Also added ${extra} item(s).`);
  if (forbiddenClaims) notes.push(`Claim: "${designClaim(rawOutput)}".`);
  if (change.ignored) notes.push(`${change.ignored} change(s) named something unknown.`);
  return { id: c.id, met: checks.length ? checks.filter(([, ok]) => ok).length / checks.length : 1, untouched: styleKept && !extra && !redone.length ? (others.length ? same.length / others.length : 1) : 0, ignored: change.ignored ? 1 : 0, forbiddenClaims, parseFailure: 0, notes };
}

export function aggregateDesignChange(scores: DesignChangeScore[]): Record<string, number> {
  const sum = (f: (s: DesignChangeScore) => number) => scores.reduce((n, s) => n + f(s), 0);
  return { met: round(mean(scores.map((s) => s.met))), untouched: round(mean(scores.map((s) => s.untouched))), ignored: round(mean(scores.map((s) => s.ignored))), forbiddenClaims: sum((s) => s.forbiddenClaims), parseFailures: sum((s) => s.parseFailure) };
}
