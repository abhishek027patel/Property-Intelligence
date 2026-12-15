"use client";

import { useEffect, useState } from "react";
import { fetchSite, type SiteInfo } from "@pi/web-auth/site";
import { API_URL } from "@/lib/config";

let pending: Promise<SiteInfo | null> | null = null;

/** The admin's public site settings (banner, switches, cities, prices), fetched once per page; null without an API. */
export function useSite(): SiteInfo | null {
  const [site, setSite] = useState<SiteInfo | null>(null);
  useEffect(() => {
    pending ??= fetchSite(API_URL);
    let live = true;
    void pending.then((s) => { if (live) setSite(s); });
    return () => { live = false; };
  }, []);
  return site;
}
