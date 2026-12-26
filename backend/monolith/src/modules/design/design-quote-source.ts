import { cityOf, type CostItem } from "../../domain/cost-library.ts";
import { pricedParts, type PartsList } from "../../domain/design-parts.ts";
import type { Design, DesignVersion } from "../../domain/design.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import { z } from "zod";
import { designQuoteProblems, estimateForParts, linesForTrade, MAX_QUOTE_PARTS, requestTitle, sharedPart } from "../../domain/design-quotes.ts";
import { SERVICE_CATEGORIES, type DesignScope, type QuoteRequest } from "../../domain/vendors.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import type { DesignProperties, DesignProperty } from "./design-report-source.ts";

/** What the vendors module may know of a design: its parts and, when linked, the property. Never the plan. */
export type DesignForQuotes = { id: string; latestVersion: number; property: DesignProperty | null; parts: (version: number, city: string) => Promise<PartsList | null> };
export type DesignQuoteSource = (ownerId: string, designId: string) => Promise<DesignForQuotes | null>;

/** Null for someone else's design, a deleted one, or while the Studio is switched off. */
export function createDesignQuoteSource(deps: { enabled: boolean; designs: AggregateStore<Design>; versions: AggregateStore<DesignVersion>; properties: DesignProperties; rates: Pick<AggregateStore<CostItem>, "find"> }): DesignQuoteSource {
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

export const designRequestSchema = z.object({
  version: z.number().int().positive(),
  category: z.enum(SERVICE_CATEGORIES),
  partIds: z.array(z.string().max(80)).max(MAX_QUOTE_PARTS + 20),
  city: z.string().trim().max(60).default(""),
  note: z.string().trim().max(1200).default(""),
  consent: z.boolean(),
});

/** What a request to makers says: its own copy of the chosen parts. Who is asked, and when, is the vendors module's. */
export type DesignAsk = Required<Pick<QuoteRequest, "propertyId" | "designId" | "category" | "city" | "propertyType" | "title" | "scope" | "estimate" | "estimateBasis">> & { design: DesignScope };

export async function designAsk(source: DesignQuoteSource, ownerId: string, designId: string, body: z.infer<typeof designRequestSchema>): Promise<DesignAsk> {
  const d = await source(ownerId, designId);
  if (!d) throw notFound("Design");
  const city = body.city || (d.property ? cityOf(d.property.location) : "");
  const list = await d.parts(body.version, city);
  if (!list) throw notFound(`Version ${body.version}`);
  const input = { ...body, city, partIds: [...new Set(body.partIds)] };
  const problems = designQuoteProblems(input, list.lines);
  if (problems.length) throw new ProblemError(422, "invalid-quote-request", "The request is not complete", problems.join(" "), problems.map((message) => ({ field: "body", code: "invalid", message })));
  const lines = linesForTrade(list.lines, body.category).filter((l) => input.partIds.includes(l.id)), parts = lines.map(sharedPart), estimate = estimateForParts(lines);
  return {
    propertyId: d.property?.id ?? null, designId, design: { designId, version: body.version, approximate: list.approximate, parts }, category: body.category, city,
    propertyType: d.property?.type ?? "Home", title: requestTitle(body.category, parts), scope: body.note || "Please quote for the parts below, with delivery and fitting.",
    estimate: estimate?.range ?? null, estimateBasis: estimate?.basis ?? null,
  };
}
