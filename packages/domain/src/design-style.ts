/** Colours and names for drawing a design: the styles the Studio knows, and what a finish looks like. Small on purpose: every page that shows a design loads it. */
import { coloursNamed } from "./design-surfaces.ts";
import type { DesignStyle, ItemType, StylePalette, Wall } from "./design.ts";

/* ---------- Styles the rules know. Customer finishes: the platform palette does not apply to them. ---------- */

export type StylePreset = DesignStyle & { id: string; words: RegExp; palette: StylePalette };
export const STYLE_PRESETS: StylePreset[] = [
  { id: "walnut", name: "Warm walnut", notes: "Walnut floor and joinery, deep green fabric, warm lights.", words: /\b(walnut|dark(er)? (wood|finish|colou?rs?|tones?)|classic)\b/i, palette: { floor: "#6E4A33", tile: "#9EA3A3", wood: "#8A5E42", fabric: "#4F5B54", stone: "#2F3236" } },
  { id: "white", name: "Bright minimal", notes: "Pale ash floor, white joinery, blue-grey fabric, neutral lights.", words: /\b(white|ash|minimal(ist)?|bright(er)?|scandinavian|scandi|light(er)? (wood|finish|colou?rs?|tones?))\b/i, palette: { floor: "#D8D4CC", tile: "#D4D8DA", wood: "#ECE8E1", fabric: "#A9B4BE", stone: "#5B6066" } },
  { id: "oak", name: "Calm light oak", notes: "Light oak floor and joinery, soft grey fabric, warm lights.", words: /\b(oak|calm|modern|japandi|natural wood)\b/i, palette: { floor: "#C9A27A", tile: "#BFC3C6", wood: "#DDBF97", fabric: "#8E9AA6", stone: "#3D3F43" } },
];
/** Shown until a style is chosen. */
export const NEUTRAL_PALETTE: StylePalette = { floor: "#3F434A", tile: "#4A4F57", wood: "#8B919B", fabric: "#6B7280", stone: "#2A2D33" };
export const paletteFor = (style: DesignStyle | null): StylePalette => style?.palette ?? STYLE_PRESETS.find((p) => p.name === style?.name)?.palette ?? NEUTRAL_PALETTE;

/** The colour to draw a finish in, or null to use the design's own palette. Customer finishes: the platform palette does not apply. */
export const finishColour = (finish: string | null): string | null => (finish ? coloursNamed(finish)[0]?.hex ?? null : null);

/** Which part of a piece takes the customer's colour. "none": it looks one way in every drawing. */
export type Taking = "cloth" | "wood" | "either" | "none";
export const looksOf = (type: ItemType): Taking =>
  /^(SOFA|ARMCHAIR|RUG)$/.test(type) ? "cloth" : /^(BED_|CHAIR$)/.test(type) ? "either" : /^(TV|PLANT|TOILET|SHOWER|BATHTUB|WASHING_MACHINE)$/.test(type) ? "none" : "wood";
const WOODEN = /\b(walnut|teak|oak|ash|wenge|cherry|maple|wood(en)?|veneer|laminate|plywood)\b/i;
export type OwnColours = { wood: string | null; cloth: string | null };
/** A walnut bed has a walnut frame; a green bed has a green cover. */
export function ownColours(i: { type: ItemType; finish: string | null }): OwnColours {
  const c = finishColour(i.finish), on = looksOf(i.type), cloth = on === "cloth" || (on === "either" && !WOODEN.test(i.finish ?? ""));
  return { wood: on === "none" || cloth ? null : c, cloth: cloth ? c : null };
}

/** The walls as drawn. */
export const WALL_NAMES: Record<Wall, string> = { N: "top", E: "right", S: "bottom", W: "left" };
