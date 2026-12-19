/** Pure helpers for the forms (tested without React Native). */

/** Today's date in India (IST, UTC+5:30) as YYYY-MM-DD. */
export function todayInIndia(now: number = Date.now()): string {
  return new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);
}

/** "₹1,25,000" or "125000" → 125000; blank → null; anything else → NaN, which the domain rules reject. */
export function parseRupees(text: string): number | null {
  const t = text.replace(/[,₹\s]/g, "");
  if (!t) return null;
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : Number.NaN;
}

/** Adds or removes one id, keeping at most `max`. */
export function toggleId(ids: readonly string[], id: string, max = Number.POSITIVE_INFINITY): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  return ids.length < max ? [...ids, id] : [...ids];
}
