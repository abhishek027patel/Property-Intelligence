/** Platform settings an admin can change without a release (SSOT 140.5 W3). Prices are a Phase 0 business decision. */
import { PRODUCTS } from "./operations.ts";
import type { AiPrice } from "./analytics.ts";
import { DRAFT_POLICIES, policyProblems, type PolicyVersions } from "./privacy.ts";
import { catalogueProblems, type Offer, type Product } from "./pricing.ts";
import { defaultFeatures, siteProblems, type Announcement, type Features } from "./site.ts";

/** A product as the settings keep it (pricing.ts). */
export type ProductSetting = Product;

export type PlatformSettings = {
  products: Product[];
  /** Offers (apply by themselves) and coupons (need a code). */
  offers: Offer[];
  /** Cities served; empty = every city. */
  cities: string[];
  announcement: Announcement | null;
  features: Features;
  /** For the AI usage estimate only; what the provider bills is the real cost. */
  aiPrices: AiPrice[];
  /** Versions of the customer terms and privacy notice. Changing a version asks customers to accept again. */
  policies: PolicyVersions;
  updatedAt: string | null;
  updatedBy: string | null;
};

export function defaultSettings(): PlatformSettings {
  return {
    products: Object.entries(PRODUCTS).map(([name, p]) => ({ name, description: p.description, siteVisit: p.siteVisit, priceInr: p.priceInr, cityPrices: [], available: p.available })),
    offers: [],
    cities: [],
    announcement: null,
    features: defaultFeatures(),
    aiPrices: [],
    policies: { ...DRAFT_POLICIES },
    updatedAt: null,
    updatedBy: null,
  };
}

export function settingsProblems(s: PlatformSettings): string[] {
  const problems: string[] = [...catalogueProblems(s.products, s.offers), ...siteProblems(s)];
  const seen = new Set<string>();
  for (const a of s.aiPrices) {
    const key = `${a.provider}|${a.model}`;
    if (seen.has(key)) problems.push(`${a.provider} ${a.model}: listed twice.`);
    seen.add(key);
    if (a.inputPerMillionInr < 0 || a.outputPerMillionInr < 0) problems.push(`${a.provider} ${a.model}: prices cannot be negative.`);
  }
  problems.push(...policyProblems(s.policies));
  return problems;
}

type SavedProduct = Partial<Product> & { name: string; priceInr: number; description: string; available: boolean };

/** Settings saved before a field existed get its default (products saved before dynamic pricing included). */
export function withDefaults(s: Partial<Omit<PlatformSettings, "products">> & { products?: SavedProduct[] }): PlatformSettings {
  const d = defaultSettings();
  const products = s.products?.map((p): Product => ({
    name: p.name,
    description: p.description,
    siteVisit: p.siteVisit ?? PRODUCTS[p.name]?.siteVisit ?? true,
    priceInr: p.priceInr,
    cityPrices: p.cityPrices ?? [],
    available: p.available,
  }));
  return { ...d, ...s, products: products ?? d.products, features: { ...d.features, ...(s.features ?? {}) }, policies: { ...d.policies, ...(s.policies ?? {}) } };
}
