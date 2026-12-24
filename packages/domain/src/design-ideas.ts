/**
 * Things to try, shown as buttons beside the chat. Each has a small condition of its own, so a page can offer them
 * without loading the chat rules; the tests run every offered idea through the real rules.
 */
import { openingLine, openingsAt, sharedLength, sharedWall, wallLine, type DesignData, type DesignRoom } from "./design.ts";
import { lightsIn } from "./design-lights.ts";
import { atWall, canSlide, fitOf, loftHeight, wallCabinets, windowsBehind } from "./design-modules.ts";

type Look = { data: DesignData; selectedId?: string | null };
type Idea = [text: string, works: (l: Look) => boolean];

const named = (d: DesignData, name: string) => d.rooms.find((r) => r.name.toLowerCase() === name.toLowerCase());
const only = (d: DesignData, type: DesignRoom["type"]) => { const all = d.rooms.filter((r) => r.type === type); return all.length === 1 ? all[0]! : undefined; };
const apart = (a?: DesignRoom, b?: DesignRoom) => Boolean(a && b && !sharedWall(a, b));
/** A wall in common, long enough for a door, that has none. */
const noDoor = (d: DesignData, a?: DesignRoom, b?: DesignRoom) => { const s = a && b && sharedWall(a, b); return Boolean(s && s.to - s.from >= 1000 && !openingsAt(d, a).some((o) => openingsAt(d, b).includes(o))); };
const has = (d: DesignData, type: string) => d.items.filter((i) => i.type === type);

const INSIDE: Idea[] = [
  ["Make it sliding", ({ data, selectedId }) => { const i = has(data, "WARDROBE").find((x) => x.id === selectedId), f = i && fitOf(data, i); return Boolean(f && f.front === "HINGED" && canSlide(i.width)); }],
  ["Add a loft", ({ data, selectedId }) => { const i = has(data, "WARDROBE").find((x) => x.id === selectedId), f = i && fitOf(data, i); return Boolean(f && !f.above && loftHeight(i, data.rooms.find((r) => r.id === i.roomId)) > 0); }],
  ["Add drawers to the wardrobe", ({ data, selectedId }) => { const i = has(data, "WARDROBE").find((x) => x.id === selectedId); return Boolean(i && fitOf(data, i)?.modules.some((m) => m.type !== "INNER_DRAWERS")); }],
];
const run = (l: Look) => { const i = has(l.data, "KITCHEN_COUNTER").find((x) => x.id === l.selectedId), f = i && fitOf(l.data, i), room = only(l.data, "KITCHEN"); return i && f && room ? { i, f, room, runs: has(l.data, "KITCHEN_COUNTER").length } : null; };
const KITCHEN: Idea[] = [
  ["Make the kitchen L-shaped", (l) => { const k = run(l); return Boolean(k && k.runs === 1 && Math.min(k.room.width, k.room.depth) >= 2400); }],
  ["Add wall cabinets to the kitchen", (l) => { const k = run(l); return Boolean(k && !k.f.above && wallCabinets(l.data, k.i, { ...k.f, above: true }).length); }],
  ["Swap the sink and the hob", (l) => { const k = run(l); return Boolean(k && atWall(l.data, k.i) && ["SINK", "HOB"].every((t) => k.f.modules.some((m) => m.type === t)) && !windowsBehind(l.data, k.i).length); }],
];
/** First while an inspected home is not joined up, or has rooms without doors. */
const ROOMS: Idea[] = [
  ["The kitchen is to the right of the living room", ({ data: d }) => apart(only(d, "KITCHEN"), only(d, "LIVING"))],
  ["The primary bedroom is below the living room", ({ data: d }) => apart(named(d, "Primary bedroom"), only(d, "LIVING"))],
  ["The primary bathroom is next to the primary bedroom", ({ data: d }) => apart(named(d, "Primary bathroom"), named(d, "Primary bedroom"))],
  ["Bedroom 2 is next to the primary bedroom", ({ data: d }) => apart(named(d, "Bedroom 2"), named(d, "Primary bedroom"))],
  ["Add a door between the kitchen and the living room", ({ data: d }) => noDoor(d, only(d, "KITCHEN"), only(d, "LIVING"))],
  ["Add a door between the living room and the primary bedroom", ({ data: d }) => noDoor(d, only(d, "LIVING"), named(d, "Primary bedroom"))],
  ["Add a main door on the left wall of the living room", ({ data: d }) => { const r = only(d, "LIVING"), l = r && wallLine(r, "W"); return Boolean(r && l && d.layout === "BY_OWNER" && !d.rooms.some((o) => o !== r && sharedWall(r, o)?.wall === "W") && !d.openings.some((o) => { const h = d.rooms.find((x) => x.id === o.roomId); return h && sharedLength(openingLine(o, h), l) > 1; })); }],
];
/** First in 3D, where they can be seen best. */
const LOOKS: Idea[] = [
  ["White marble floor in the living room", ({ data: d }) => { const r = only(d, "LIVING"); return Boolean(r && !r.surfaces?.floor); }],
  ["Sage green walls in the bedrooms", ({ data: d }) => { const b = d.rooms.filter((r) => r.type === "BEDROOM"); return b.length > 0 && b.every((r) => !r.surfaces?.walls); }],
  ["Warm lights in every room", ({ data: d }) => d.rooms.length > 0 && !d.lights?.length],
  ["Add ceiling strip lights in the living room", ({ data: d }) => { const r = only(d, "LIVING"); return Boolean(r && !lightsIn(d, r).some((l) => l.fixture === "STRIP")); }],
  ["Hexagon tiles in the bathroom", ({ data: d }) => { const b = d.rooms.filter((r) => r.type === "BATHROOM"); return b.length > 0 && b.every((r) => !r.surfaces?.floor); }],
];
/** For a home drawn from its floor plan, which starts empty. */
const roomy = (r: DesignRoom | undefined, most: number, least: number) => Boolean(r && Math.min(r.width, r.depth) >= most && Math.max(r.width, r.depth) >= least);
const FURNISH: Idea[] = [
  ["Add a sofa in the living room", ({ data: d }) => { const r = only(d, "LIVING"); return roomy(r, 3000, 3600) && !d.items.some((i) => i.roomId === r!.id); }],
  ["Add a king bed in the master bedroom", ({ data: d }) => { const r = named(d, "Master bedroom"); return roomy(r, 3200, 3600) && !d.items.some((i) => i.roomId === r!.id); }],
];
const ANY: Idea[] = [
  ["Make the sofa bigger", ({ data: d }) => { const s = has(d, "SOFA"), r = s.length === 1 && d.rooms.find((x) => x.id === s[0]!.roomId); return Boolean(r && s[0]!.width <= 2400 && Math.min(r.width, r.depth) > 3200); }],
  ["Make the sofa dark green", ({ data: d }) => { const s = has(d, "SOFA"); return s.length === 1 && !s[0]!.finish && !s[0]!.product; }],
  ["Try darker wood", ({ data: d }) => d.style?.name !== "Warm walnut"],
  ["Try light oak", ({ data: d }) => d.style?.name !== "Calm light oak"],
  ["Add 2 plants in the living room", ({ data: d }) => { const r = only(d, "LIVING"); return Boolean(r && r.width * r.depth > 12_000_000 && !has(d, "PLANT").length); }],
];

/** Up to `most` ideas that would work on this design now, the most fitting first, without those already `used`. */
export function ideasFor(look: Look, opts: { in3d?: boolean; used?: readonly (string | null)[]; most?: number } = {}): string[] {
  const all = [...INSIDE, ...KITCHEN, ...(look.data.layout ? ROOMS : []), ...FURNISH, ...(opts.in3d ? LOOKS : []), ...ANY];
  return all.filter(([text, works]) => !opts.used?.includes(text) && works(look)).slice(0, opts.most ?? 4).map(([text]) => text);
}
