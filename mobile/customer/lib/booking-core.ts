/** Dates the customer can pick for the visit: tomorrow onwards, in India's calendar (not the phone's time zone). */
export function nextDates(count: number, nowMs: number): string[] {
  const ist = new Date(nowMs + 5.5 * 3600_000);
  const start = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  return Array.from({ length: count }, (_, i) => new Date(start + (i + 1) * 86_400_000).toISOString().slice(0, 10));
}

/** "Mon 21 Dec" for a YYYY-MM-DD date. */
export function shortDate(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
}
