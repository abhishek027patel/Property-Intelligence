/**
 * Cost library (SSOT 14, 130.10). Admin-kept unit rates that report authors use to estimate a finding, so the same
 * work is priced the same way and every estimate carries its range, assumptions, exclusions, confidence, date and
 * geography. A library estimate is still a platform estimate: never a quote, never an actual cost.
 */
import type { SystemName } from "./property.ts";
import { confidenceLabel, formatInrRange, type ConfidenceBand, type InrRange } from "./trust.ts";

export const COST_UNITS = ["job", "sq ft", "running ft", "point", "fixture", "room"] as const;
export type CostUnit = (typeof COST_UNITS)[number];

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
  return problems;
}

const sameCity = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The city a report location starts with, e.g. "Indore, Madhya Pradesh" → "Indore". */
export function cityOf(location: string): string {
  return location.split(",")[0]?.trim() ?? "";
}

/** Active items for a system that apply to the city, most specific (city-listed) first. */
export function itemsFor(items: CostItem[], system: SystemName, city: string): CostItem[] {
  return items
    .filter((i) => i.active && i.system === system && (i.cities.length === 0 || i.cities.some((c) => sameCity(c, city))))
    .sort((a, b) => Number(b.cities.length > 0) - Number(a.cities.length > 0) || a.title.localeCompare(b.title));
}

export type LibraryEstimate = { range: InrRange; basis: string };

/** Range for a quantity, rounded outward to ₹500, with the basis every estimate must show. */
export function estimateFromItem(item: CostItem, quantity: number, city: string): LibraryEstimate | { problem: string } {
  if (!Number.isFinite(quantity) || quantity <= 0) return { problem: "Enter a quantity above zero." };
  if (item.unit === "job" && quantity !== 1) return { problem: "This rate is for the whole job; use a quantity of 1." };
  const min = Math.floor((item.minPerUnit * quantity) / 500) * 500;
  const max = Math.ceil((item.maxPerUnit * quantity) / 500) * 500;
  const range = { min: Math.max(min, 500), max: Math.max(max, 1000) };
  const where = item.cities.length ? item.cities.join(", ") : `all cities (${city || "location not set"})`;
  const qty = item.unit === "job" ? "whole job" : `${quantity} ${item.unit}`;
  const basis = [
    `Platform estimate ${formatInrRange(range)} from the cost library: ${item.title}, ${qty}, ${where}.`,
    `${confidenceLabel[item.confidence]}; source: ${item.source}; rates updated ${item.updatedAt.slice(0, 10)}.`,
    `Assumes ${item.assumptions.replace(/\.$/, "")}. Excludes ${item.exclusions.replace(/\.$/, "")}.`,
    "Not a quote.",
  ].join(" ");
  return { range, basis };
}
