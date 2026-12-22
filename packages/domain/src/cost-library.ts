/**
 * Cost library (SSOT 14, 130.10). Admin-kept unit rates that report authors use to estimate a finding, so the same
 * work is priced the same way and every estimate carries its range, assumptions, exclusions, confidence, date and
 * geography. A library estimate is still a platform estimate: never a quote, never an actual cost.
 */
import { ITEM_TYPES, ITEM_TYPE_KEYS, type ItemType } from "./design.ts";
import type { SystemName } from "./property.ts";
import { confidenceLabel, formatInrRange, formatInrRangeFull, type ConfidenceBand, type InrRange } from "./trust.ts";

export const COST_UNITS = ["job", "sq ft", "running ft", "point", "fixture", "room", "piece"] as const;
export type CostUnit = (typeof COST_UNITS)[number];

/** Surfaces a design can have redone, next to its furniture. */
export const SURFACES = { FLOOR: "Flooring", TILE_FLOOR: "Floor tiles (kitchen, bathroom, utility, balcony)", WALL_PAINT: "Wall paint" } as const;
export type SurfaceKey = keyof typeof SURFACES;
/** What a rate prices in the Design Studio's parts list (SSOT 137.10). "Other" items are named freely, so no rate fits them. */
export type DesignPart = Exclude<ItemType, "OTHER"> | SurfaceKey;
export const DESIGN_PARTS = [...(Object.keys(SURFACES) as SurfaceKey[]), ...ITEM_TYPE_KEYS.filter((k) => k !== "OTHER")] as DesignPart[];
export const isSurface = (part: DesignPart): part is SurfaceKey => part in SURFACES;
export const designPartLabel = (part: DesignPart): string => (isSurface(part) ? SURFACES[part] : ITEM_TYPES[part].name);
/** Furniture: per piece, per running foot of width, or per square foot of front. Surfaces: per square foot. */
export const designUnits = (part: DesignPart): CostUnit[] => (isSurface(part) ? ["sq ft"] : ["piece", "running ft", "sq ft"]);

export type CostItem = {
  id: string;
  title: string;
  system: SystemName;
  unit: CostUnit;
  /** Rupees per unit, low and high. */
  minPerUnit: number;
  maxPerUnit: number;
  /** Cities the rate applies to; empty means every city. */
  cities: string[];
  assumptions: string;
  exclusions: string;
  confidence: ConfidenceBand;
  /** Where the range comes from, e.g. "3 vendor quotes, Indore, Nov 2026". */
  source: string;
  /** Also prices this part in the Design Studio; absent or null for repair work only. */
  design?: DesignPart | null;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
};

export type CostItemInput = Omit<CostItem, "id" | "updatedAt" | "updatedBy">;

const MAX_PER_UNIT = 1_00_00_000;

/** Everything wrong with an item, in plain words. */
export function costItemProblems(item: CostItemInput): string[] {
  const problems: string[] = [];
  if (item.title.trim().length < 3) problems.push("Give the work a name.");
  if (!COST_UNITS.includes(item.unit)) problems.push("Choose a unit.");
  if (!Number.isFinite(item.minPerUnit) || !Number.isFinite(item.maxPerUnit) || item.minPerUnit <= 0) problems.push("Rates must be positive amounts in rupees.");
  else if (item.minPerUnit > item.maxPerUnit) problems.push("The low rate is above the high rate.");
  else if (item.maxPerUnit > MAX_PER_UNIT) problems.push("The high rate looks too large; check the unit.");
  else if (item.minPerUnit === item.maxPerUnit) problems.push("Give a range, not one figure: estimates are never precise (SSOT 14).");
  if (item.assumptions.trim().length < 10) problems.push("Say what the range assumes (scope, materials, access).");
  if (item.exclusions.trim().length < 5) problems.push("Say what the range excludes.");
  if (item.source.trim().length < 5) problems.push("Say where the range comes from.");
  if (item.design && !designUnits(item.design).includes(item.unit)) problems.push(`In the Design Studio, ${designPartLabel(item.design).toLowerCase()} is priced per ${designUnits(item.design).join(", ")}.`);
  return problems;
}

const sameCity = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The city a report location starts with, e.g. "Indore, Madhya Pradesh" → "Indore". */
export function cityOf(location: string): string {
  return location.split(",")[0]?.trim() ?? "";
}

const appliesIn = (i: CostItem, city: string) => i.cities.length === 0 || i.cities.some((c) => sameCity(c, city));

/** Active items for a system that apply to the city, most specific (city-listed) first. Furniture rates are for designs, not repairs. */
export function itemsFor(items: CostItem[], system: SystemName, city: string): CostItem[] {
  return items
    .filter((i) => i.active && i.system === system && (!i.design || isSurface(i.design)) && appliesIn(i, city))
    .sort((a, b) => Number(b.cities.length > 0) - Number(a.cities.length > 0) || a.title.localeCompare(b.title));
}

const BAND = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;
/** The one rate used for a design part: the city's own first, then the most confident, then the newest. */
export function rateForPart(items: CostItem[], part: DesignPart, city: string): CostItem | null {
  return items
    .filter((i) => i.active && i.design === part && appliesIn(i, city))
    .sort((a, b) => Number(b.cities.length > 0) - Number(a.cities.length > 0) || BAND[a.confidence] - BAND[b.confidence] || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))[0] ?? null;
}

export type LibraryEstimate = { range: InrRange; basis: string };

/** Range for a quantity, rounded outward (to ₹500, or a finer step for small parts), with the basis every estimate must show. */
export function estimateFromItem(item: CostItem, quantity: number, city: string, step = 500): LibraryEstimate | { problem: string } {
  if (!Number.isFinite(quantity) || quantity <= 0) return { problem: "Enter a quantity above zero." };
  if (item.unit === "job" && quantity !== 1) return { problem: "This rate is for the whole job; use a quantity of 1." };
  const min = Math.floor((item.minPerUnit * quantity) / step) * step;
  const max = Math.ceil((item.maxPerUnit * quantity) / step) * step;
  const range = { min: Math.max(min, step), max: Math.max(max, step * 2) };
  const where = item.cities.length ? item.cities.join(", ") : `all cities (${city || "location not set"})`;
  const qty = item.unit === "job" ? "whole job" : `${quantity} ${item.unit}${item.unit === "piece" && quantity !== 1 ? "s" : ""}`;
  const basis = [
    `Platform estimate ${(step < 500 ? formatInrRangeFull : formatInrRange)(range)} from the cost library: ${item.title}, ${qty}, ${where}.`,
    `${confidenceLabel[item.confidence]}; source: ${item.source}; rates updated ${item.updatedAt.slice(0, 10)}.`,
    `Assumes ${item.assumptions.replace(/\.$/, "")}. Excludes ${item.exclusions.replace(/\.$/, "")}.`,
    "Not a quote.",
  ].join(" ");
  return { range, basis };
}
