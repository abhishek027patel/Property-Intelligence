/**
 * Condition-aware design (SSOT 137.6–137.7): what a property's inspection and report give to a design, once the owner
 * agrees.
 *
 * - Rooms: the sizes the inspector measured. An inspection does not record how rooms connect, or their doors and windows,
 *   so rooms are laid side by side with gaps and the design says so. It never draws a floor plan nobody measured.
 * - Condition notes: the report's open findings, matched to rooms by name, with what they mean for the design. They link
 *   back to the finding, keep its severity and verification as separate facts, inform, and never block.
 *
 * Notes are worked out from the report each time and are never stored in the design, so they are always current and stop
 * the moment the owner withdraws their agreement.
 */
import { createDesignEditor, lower, WALL_NAMES } from "./design-editor.ts";
import { layInRows } from "./design-rooms.ts";
import { compassIn, MAIN_ROOM, roomTypeOf, roomTypesIn } from "./design-words.ts";
import { compassSide, DESIGN_LIMITS, footprint, roomGroups, wallLine, type DesignData, type DesignItem, type DesignRoom, type ItemType, type RoomType, type Wall } from "./design.ts";
import type { RoomDimension } from "./inspection.ts";
import type { Finding } from "./property.ts";

/* ---------- Rooms ---------- */

const metres = (v: string): number | null => {
  const n = Number(v.trim());
  return v.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : null;
};

/** The inspector's rooms as design rooms; rooms without a usable length and width are left out. */
export function measuredRooms(rooms: readonly RoomDimension[]): DesignRoom[] {
  const used = new Map<string, number>();
  const sized = rooms.flatMap((r) => {
    const width = metres(r.lengthM), depth = metres(r.widthM);
    if (!width || !depth || width > DESIGN_LIMITS.roomMm || depth > DESIGN_LIMITS.roomMm) return [];
    const given = r.room.trim().slice(0, 50) || "Room", key = given.toLowerCase(), n = (used.get(key) ?? 0) + 1;
    used.set(key, n);
    const height = metres(r.heightM);
    return [{ name: n > 1 ? `${given} ${n}` : given, width, depth, ceilingHeight: height && height <= 10_000 ? height : null }];
  });
  // In the inspector's order.
  const kept = sized.slice(0, DESIGN_LIMITS.rooms), at = layInRows(kept);
  return kept.map((r, i) => ({ id: `room-${i + 1}`, name: r.name, type: roomTypeOf(r.name), ...at[i]!, width: r.width, depth: r.depth, ceilingHeight: r.ceilingHeight, measurement: "INSPECTOR" }));
}

/** What a room of each kind starts with, like the platform templates; only what fits is placed. */
const STARTER: Partial<Record<RoomType, ItemType[]>> = {
  LIVING: ["SOFA", "TV_UNIT", "DINING_TABLE"], DINING: ["DINING_TABLE"], BEDROOM: ["BED_QUEEN", "WARDROBE"], KITCHEN: ["KITCHEN_COUNTER", "FRIDGE"], STUDY: ["DESK", "BOOKSHELF"], UTILITY: ["WASHING_MACHINE"],
};

/** A starting design from the inspector's room sizes, or null when the inspection has none. */
export function designFromInspection(rooms: readonly RoomDimension[]): DesignData | null {
  const placed = measuredRooms(rooms);
  if (!placed.length) return null;
  const ed = createDesignEditor({ layout: "SIDE_BY_SIDE", rooms: placed, openings: [], items: [], style: null });
  for (const room of placed) for (const type of STARTER[room.type] ?? []) if (ed.ops.length < DESIGN_LIMITS.patchOps) ed.add({ type }, [room]);
  return ed.data;
}

/* ---------- Condition notes ---------- */

export type ConditionNote = {
  findingId: string;
  title: string;
  /** Where the report says it is, in its own words. */
  location: string;
  severity: Finding["severity"];
  verification: Finding["verification"];
  issue: Finding["issue"];
  professionalReview: Finding["professionalReview"];
  /** The room in this design, when the location names one; null for the rest of the home. */
  roomId: string | null;
  roomName: string | null;
  /** The side of that room on the plan, when the report names a compass wall and the owner said where north is. */
  wall: Wall | null;
  /** What it means for this design. */
  advice: string;
  /** Items the advice is about. */
  itemIds: string[];
};

/** A finished and checked repair, or nothing found, says nothing to a designer. */
const SETTLED: Finding["issue"][] = ["NO_ISSUE_OBSERVED", "COMPLETION_VERIFIED", "WARRANTY_VERIFIED"];
const MOISTURE = /\b(damp\w*|moist\w*|seep\w*|leak\w*|water[- ]?(stain|mark|damage)\w*|mou?ld\w*|efflorescence)\b/i;
const CRACK = /\bcrack\w*\b/i;
/** Things that trap damp against a wall, or are spoiled by it. */
const DAMP_ITEMS: ItemType[] = ["WARDROBE", "BOOKSHELF", "STORAGE", "KITCHEN_COUNTER", "BED_KING", "BED_QUEEN", "BED_SINGLE", "TV_UNIT", "DESK", "SOFA"];
const POWERED: ItemType[] = ["FRIDGE", "WASHING_MACHINE", "KITCHEN_COUNTER", "TV_UNIT", "TV"];

/** Outside the rooms: "Living room balcony" is the balcony, not the living room. */
const OUTSIDE = /\b(balcon\w*|terrace|roof\w*|facade|external|exterior|outside|common area|lobby|stair\w*)\b/i;

/**
 * The room a report's location names: its own name first, then "master" for "primary", then the only room of its kind.
 * Null when it is not clear; a note in the wrong room is worse than a note without one.
 */
export function roomForLocation(rooms: readonly DesignRoom[], location: string): DesignRoom | null {
  const l = location.toLowerCase();
  if (OUTSIDE.test(location)) {
    const outside = rooms.filter((r) => r.type === "BALCONY");
    return outside.find((r) => l.includes(r.name.toLowerCase())) ?? (outside.length === 1 && /balcon/i.test(location) ? outside[0]! : null);
  }
  const named = rooms.filter((r) => l.includes(r.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
  // "Bedroom 2, wall shared with the bathroom" names two rooms: not clear.
  if (roomTypesIn(named ? l.replace(named.name.toLowerCase(), " ") : l).some((t) => t !== (named?.type ?? roomTypeOf(location)))) return null;
  if (named) return named;
  const type = roomTypeOf(location);
  const same = rooms.filter((r) => r.type === type && type !== "OTHER");
  if (MAIN_ROOM.test(location)) return same.find((r) => MAIN_ROOM.test(r.name)) ?? null;
  // "Bedroom 3" when the design has no such room is not another bedroom.
  return same.length === 1 && !/\d/.test(location) ? same[0]! : null;
}

const list = (names: string[]) => {
  const n = [...new Set(names.map(lower))];
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : (n[0] ?? "");
};

/** "North wall", "eastern side wall"; not "north-east wall" or "north-facing bedroom". */
const COMPASS_WALL = /(?<![-\w])(north|south|east|west)(ern)? (side )?wall\b/i;
const NEAR = 150;
/** Items standing against one wall of their room. */
function against(data: DesignData, room: DesignRoom, wall: Wall): DesignItem[] {
  const l = wallLine(room, wall);
  return data.items.filter((i) => {
    if (i.roomId !== room.id) return false;
    const f = footprint(i), [a, b] = l.across === "x" ? [f.y, f.y + f.h] : [f.x, f.x + f.w];
    return Math.min(Math.abs(a - l.at), Math.abs(b - l.at)) <= NEAR;
  });
}

export const openFindings = (findings: readonly Finding[]) => findings.filter((f) => !SETTLED.includes(f.issue));

export function conditionNotes(data: DesignData, findings: readonly Finding[]): ConditionNote[] {
  return openFindings(findings)
    .map((f) => {
      const room = roomForLocation(data.rooms, f.location);
      const here = room ? data.items.filter((i) => i.roomId === room.id) : [];
      const text = `${f.title} ${f.summary}`;
      const said = room && COMPASS_WALL.exec(f.location), direction = said && compassIn(said[0]);
      // A room that is not joined to the plan yet may still be the wrong way round.
      const placed = room !== null && (!data.layout || data.rooms.length === 1 || roomGroups(data.rooms).some((g) => g.length > 1 && g.includes(room)));
      const wall = direction && data.north && placed ? compassSide(direction, data.north) : null;
      let about = here.slice(0, 0), advice: string;
      if (MOISTURE.test(text)) {
        about = (wall ? against(data, room!, wall) : here).filter((i) => DAMP_ITEMS.includes(i.type));
        advice = about.length ? `Fix the cause and let the wall dry before you put the ${list(about.map((i) => i.name))} ${wall ? "against it" : "here"}.` : `Fix the cause before painting ${wall ? "it or fitting anything against it" : "or fitting anything against the walls"}.`;
      } else if (f.system === "Electrical") {
        about = here.filter((i) => POWERED.includes(i.type));
        advice = about.length ? `Have an electrician check this before you connect the ${list(about.map((i) => i.name))}.` : "Have an electrician check this before you add lights, sockets or appliances.";
      } else if (f.system === "Structure" || CRACK.test(text)) {
        advice = "Do not change this area or fix heavy units to it until a qualified engineer has checked it.";
      } else advice = f.recommendation.trim() ? `The report recommends: ${lower(f.recommendation.trim().replace(/\.$/, ""))}.` : "Look at this before you decide on finishes here.";
      if (wall) advice += ` On this plan the ${said![1]!.toLowerCase()} wall is the ${WALL_NAMES[wall]} wall of ${room!.name}.`;
      else if (direction && placed) advice += ` The report names the ${said[1]!.toLowerCase()} wall. Mark where north is to see it on the plan.`;
      else if (direction) advice += ` The report names the ${said[1]!.toLowerCase()} wall. Join ${room!.name} to the other rooms to see it on the plan.`;
      else if (/\bwall\b/i.test(f.location)) advice += " The report names a wall, but this plan does not show which one it is, so check on site.";
      return { findingId: f.id, title: f.title, location: f.location, severity: f.severity, verification: f.verification, issue: f.issue, professionalReview: f.professionalReview, roomId: room?.id ?? null, roomName: room?.name ?? null, wall, advice, itemIds: about.map((i) => i.id) };
    });
}

/** What to say in the chat when a change puts an item where the report has a warning about it. */
export function notesForChange(notes: readonly ConditionNote[], before: DesignData): string {
  return notes
    .filter((n) => {
      const room = before.rooms.find((r) => r.id === n.roomId);
      const known = !room ? [] : n.wall ? against(before, room, n.wall) : before.items.filter((i) => i.roomId === room.id);
      return n.itemIds.some((id) => !known.some((i) => i.id === id));
    })
    .map((n) => `The report has a finding in ${n.roomName}: ${lower(n.title)}. ${n.advice}`)
    .join("\n");
}
