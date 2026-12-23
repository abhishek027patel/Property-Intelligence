/** Words for rooms and compass directions, shared by the chat rules and by what a report says about a place. */
import type { RoomType, Wall } from "./design.ts";

export const ROOM_WORDS: [RoomType, RegExp][] = [
  ["BATHROOM", /\b(bath ?rooms?|bath|washroom)\b/i],
  ["BEDROOM", /\bbed ?rooms?\b/i],
  ["LIVING", /\b(living|hall|drawing)( room)?\b/i],
  ["KITCHEN", /\bkitchen\b/i],
  ["UTILITY", /\b(utility|wash(ing)? area)\b/i],
  ["BALCONY", /\bbalcony\b/i],
  ["PASSAGE", /\b(passage|corridor)\b/i],
  ["STUDY", /\b(study room|home office)\b/i],
  ["POOJA", /\b(pooja|puja|prayer)( room)?\b/i],
  ["DINING", /\bdining (room|area)\b/i],
];

/** The kind of a room from its name, for rooms named by people ("Primary bedroom", "Utility"). */
export function roomTypeOf(name: string): RoomType {
  if (/\b(store|storage)\b/i.test(name)) return "STORE";
  if (/\bstudy\b/i.test(name)) return "STUDY";
  if (/\bdining\b/i.test(name) && !/\bliving\b/i.test(name)) return "DINING";
  return ROOM_WORDS.find(([, re]) => re.test(name))?.[0] ?? "OTHER";
}

/** Every kind of room a text mentions. */
export const roomTypesIn = (text: string): RoomType[] => ROOM_WORDS.filter(([, re]) => re.test(text)).map(([type]) => type);

/** Reports say "primary", plans say "master": the same room. */
export const MAIN_ROOM = /\b(master|primary|main) (bed|bath|wash)/i;
const COMPASS_WORDS: [Wall, RegExp][] = [["N", /\bnorth(ern)?\b/i], ["E", /\beast(ern)?\b/i], ["S", /\bsouth(ern)?\b/i], ["W", /\bwest(ern)?\b/i]];
/** The one compass direction a text names; null for none, or for more than one ("north-east"). */
export function compassIn(text: string): Wall | null {
  const found = COMPASS_WORDS.filter(([, re]) => re.test(text));
  return found.length === 1 ? found[0]![0] : null;
}

