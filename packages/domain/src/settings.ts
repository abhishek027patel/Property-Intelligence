/** Platform settings an admin can change without a release (SSOT 140.5 W3). Prices are a Phase 0 business decision. */
import { PRODUCTS, type OpsJob } from "./operations.ts";
import type { AiPrice } from "./analytics.ts";
import { DRAFT_POLICIES, policyProblems, type PolicyVersions } from "./privacy.ts";

export type ProductSetting = { name: OpsJob["product"]; priceInr: number; description: string; available: boolean };

export type PlatformSettings = {
  products: ProductSetting[];
  /** For the AI usage estimate only; what the provider bills is the real cost. */
  aiPrices: AiPrice[];
  /** Versions of the customer terms and privacy notice. Changing a version asks customers to accept again. */
  policies: PolicyVersions;
  updatedAt: string | null;
  updatedBy: string | null;
};

export function defaultSettings(): PlatformSettings {
  return {
    products: (Object.keys(PRODUCTS) as OpsJob["product"][]).map((name) => ({ name, ...PRODUCTS[name], available: true })),
    aiPrices: [],
    policies: { ...DRAFT_POLICIES },
    updatedAt: null,
    updatedBy: null,
  };
}

export function settingsProblems(s: PlatformSettings): string[] {
  const problems: string[] = [];
  if (!s.products.some((p) => p.available)) problems.push("At least one product must be available.");
  for (const p of s.products) {
    if (!Number.isInteger(p.priceInr) || p.priceInr < 100 || p.priceInr > 1_000_000) problems.push(`${p.name}: price must be a whole number of rupees between ₹100 and ₹10,00,000.`);
    if (p.description.trim().length < 10) problems.push(`${p.name}: add a description customers understand.`);
  }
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

/** Settings saved before a field existed get its default. */
export function withDefaults(s: Partial<PlatformSettings>): PlatformSettings {
  const d = defaultSettings();
  return { ...d, ...s, policies: { ...d.policies, ...(s.policies ?? {}) } };
}
