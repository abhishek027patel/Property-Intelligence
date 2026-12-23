import { cityOf, type CostItem } from "../../domain/cost-library.ts";
import { pricedParts, type PartsList } from "../../domain/design-parts.ts";
import type { Design, DesignVersion } from "../../domain/design.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import type { PropertyRecord } from "../property/property-module.ts";

/** What the vendors module may know of a design: its parts and, when linked, the property. Never the plan. */
export type DesignForQuotes = { id: string; latestVersion: number; property: PropertyRecord | null; parts: (version: number, city: string) => Promise<PartsList | null> };
export type DesignQuoteSource = (ownerId: string, designId: string) => Promise<DesignForQuotes | null>;

/** Null for someone else's design, a deleted one, or while the Studio is switched off. */
export function createDesignQuoteSource(deps: { enabled: boolean; designs: AggregateStore<Design>; versions: AggregateStore<DesignVersion>; properties: AggregateStore<PropertyRecord>; rates: AggregateStore<CostItem> }): DesignQuoteSource {
  return async (ownerId, designId) => {
    if (!deps.enabled) return null;
    const d = (await deps.designs.get(designId))?.data;
    if (!d || d.ownerId !== ownerId || d.state !== "ACTIVE") return null;
    const linked = d.link ? (await deps.properties.get(d.link.propertyId))?.data : null;
    const property = linked?.createdBy === ownerId ? linked : null;
    return {
      id: d.id,
      latestVersion: d.latestVersion,
      property,
      parts: async (version, city) => {
        const [v] = await deps.versions.find({ designId, version }, { limit: 1 });
        if (!v?.data.data || version > d.latestVersion) return null;
        return pricedParts(v.data.data, (await findEvery(deps.rates, {})).map((r) => r.data), city || (property ? cityOf(property.location) : null));
      },
    };
  };
}
