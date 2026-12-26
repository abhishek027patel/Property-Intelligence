/** Date formatting in Indian English, Asia/Kolkata. Shared by server and client components. */

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(
    new Date(iso),
  );
}

/** The date in India, as YYYY-MM-DD. In UTC it is still yesterday until 5:30 in the morning. */
export const todayInIndia = (now: number | Date = Date.now()) => new Date(Number(now) + 5.5 * 3_600_000).toISOString().slice(0, 10);

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(iso));
}

export function formatYear(iso: string): string {
  return iso.slice(0, 4);
}
