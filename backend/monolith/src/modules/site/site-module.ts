import { Router } from "express";
import { visibleAnnouncement } from "../../domain/site.ts";
import type { PlatformSettings } from "../../domain/settings.ts";

/** Only this route reads the kept copy: a booking and its price always read the settings themselves. */
export const SITE_CACHE = "site-settings";

/**
 * What every visitor's app needs before sign-in (SSOT 140.4 Admin): the announcement banner, which features are on,
 * the cities served and the products with their prices. No personal data; mounted before sign-in.
 */
export function siteRouter(deps: { settings: () => Promise<PlatformSettings> }) {
  const router = Router();
  router.get("/v1/site", async (_req, res) => {
    const s = await deps.settings();
    res.setHeader("cache-control", "public, max-age=60");
    res.json({
      announcement: visibleAnnouncement(s.announcement, new Date().toISOString()),
      features: s.features,
      cities: s.cities,
      products: s.products.filter((p) => p.available).map(({ name, description, siteVisit, priceInr, cityPrices }) => ({ name, description, siteVisit, priceInr, cityPrices })),
    });
  });
  return router;
}
