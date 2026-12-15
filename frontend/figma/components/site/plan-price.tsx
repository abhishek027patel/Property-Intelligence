"use client";

import { formatInr } from "@pi/domain/trust";
import { fromPrice } from "@pi/web-auth/site";
import { useSite } from "@/lib/site";

/** A homepage price as the admin set it ("from" the lowest city price); the built-in price without an API. */
export default function PlanPrice({ product, fallback }: { product: string; fallback: string }) {
  const p = useSite()?.products.find((x) => x.name === product);
  if (!p) return <>{fallback}</>;
  const from = fromPrice(p);
  return <>{from < p.priceInr || p.cityPrices.some((c) => c.priceInr !== p.priceInr) ? `From ${formatInr(from)}` : formatInr(p.priceInr)}</>;
}
