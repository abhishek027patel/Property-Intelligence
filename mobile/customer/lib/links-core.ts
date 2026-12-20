/**
 * Deep links (SSOT 141.4): a link to the website opens the same place in the app. Pure, so it is tested without
 * React Native. Shared Passport links are not taken over: their recipient may not be the owner, so they stay in
 * the browser.
 */

const ID = "[A-Za-z0-9-]{3,64}";
const SECTION: Record<string, string> = {
  report: "",
  overview: "",
  evidence: "",
  findings: "",
  documents: "/documents",
  costs: "/decision",
  decision: "/decision",
  passport: "/passport",
  assistant: "/assistant",
  quotes: "/quotes",
};

/** The app screen for a website path, or null to leave the link to the browser. */
export function appPathFor(path: string): string | null {
  const clean = path.split(/[?#]/)[0]?.replace(/\/+$/, "") || "/";
  if (/^\/shared(\/|$)/.test(clean)) return null;
  if (clean === "/" || clean === "/account") return "/";
  // Both website directions: /properties/ID/section (Figma) and /property/ID/section (v0).
  const m = new RegExp(`^/propert(?:y|ies)/(${ID})(?:/([a-z-]+))?(?:/(${ID}))?$`).exec(clean);
  if (m) {
    const [, id = "", section = "report", findingId] = m;
    if ((section === "report" || section === "findings") && findingId) return `/properties/${id}/findings/${findingId}`;
    const tail = SECTION[section];
    return tail === undefined ? `/properties/${id}` : `/properties/${id}${tail}`;
  }
  // The app's own paths (pi-customer://...) pass through.
  if (/^\/(properties|help|compare|settings|add-property)(\/[A-Za-z0-9_-]+)*$/.test(clean)) return clean;
  return "/";
}

/** Paths the website shares with the app, for Android app links (shared links excluded). */
export const APP_LINK_PATH_PREFIXES = ["/properties/", "/property/", "/account"] as const;

export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.host : null;
  } catch {
    return null;
  }
}
