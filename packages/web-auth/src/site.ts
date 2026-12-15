/**
 * The public site settings (GET /v1/site, no sign-in): the announcement banner, feature switches, cities served and
 * products with prices, as an admin set them. Shared by both customer frontends.
 */
import type { CityPrice } from "@pi/domain/pricing";
import type { AnnouncementTone, Features } from "@pi/domain/site";

export type SiteProduct = { name: string; description: string; siteVisit: boolean; priceInr: number; cityPrices: CityPrice[] };

export type SiteInfo = {
  announcement: { text: string; tone: AnnouncementTone } | null;
  features: Features;
  cities: string[];
  products: SiteProduct[];
};

/** null when there is no API or it does not answer: the apps then keep their built-in defaults. */
export async function fetchSite(apiUrl: string | null, init?: RequestInit): Promise<SiteInfo | null> {
  if (!apiUrl) return null;
  try {
    const res = await fetch(`${apiUrl}/v1/site`, { ...init, headers: { accept: "application/json" } });
    return res.ok ? ((await res.json()) as SiteInfo) : null;
  } catch {
    return null;
  }
}

/** "Starting from" price for marketing: the lowest of the base and city prices. */
export function fromPrice(p: SiteProduct): number {
  return Math.min(p.priceInr, ...p.cityPrices.map((c) => c.priceInr));
}
