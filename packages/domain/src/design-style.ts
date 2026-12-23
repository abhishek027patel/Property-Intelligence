/** Colours and names for drawing a design: the styles the Studio knows, and what a finish looks like. Small on purpose: every page that shows a design loads it. */
import type { DesignStyle, StylePalette, Wall } from "./design.ts";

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

const FINISH_COLOURS: [RegExp, string][] = [[/off-white|cream/i, "#EFEAE0"], [/white/i, "#F4F4F2"], [/black/i, "#2B2B2D"], [/gr[ae]y/i, "#9A9DA1"], [/blue/i, "#54708F"], [/green/i, "#5E7A64"], [/red/i, "#9C4A44"], [/brown|walnut/i, "#7A5239"], [/beige/i, "#D9CBB4"], [/teak/i, "#A8713F"], [/oak/i, "#D9BB90"], [/ash/i, "#DCD3C4"]];
/** The colour to draw a finish in, or null to use the design's own palette. Customer finishes: the platform palette does not apply. */
export const finishColour = (finish: string | null): string | null => (finish ? FINISH_COLOURS.find(([re]) => re.test(finish))?.[1] ?? null : null);

/** The walls as drawn. */
export const WALL_NAMES: Record<Wall, string> = { N: "top", E: "right", S: "bottom", W: "left" };
