/**
 * Site controls an admin changes without a release (SSOT 140.4 Admin): the announcement banner, the cities served and
 * feature switches. Each switch is enforced by the API, not only hidden in the apps.
 */
import { sameCity } from "./pricing.ts";

export type AnnouncementTone = "info" | "warning";

export type Announcement = {
  text: string;
  tone: AnnouncementTone;
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

export const FEATURES = {
  bookings: { label: "New bookings", description: "Customers can book inspections and reviews. Turn off to pause new bookings; existing jobs carry on." },
  onlinePayments: { label: "Online payment", description: "Customers can pay through the payment link (when a payment provider is configured)." },
  assistant: { label: "AI assistant", description: "Customers can ask the assistant about their report." },
  documentUploads: { label: "Document uploads", description: "Customers can upload property documents." },
} as const;

export type FeatureKey = keyof typeof FEATURES;
export type Features = Record<FeatureKey, boolean>;

export const FEATURE_KEYS = Object.keys(FEATURES) as FeatureKey[];

export function defaultFeatures(): Features {
  return { bookings: true, onlinePayments: true, assistant: true, documentUploads: true };
}

/** The message a refused request gives when its feature is switched off. */
export function featureOffMessage(key: FeatureKey): string {
  return {
    bookings: "New bookings are paused for now. Please try again later.",
    onlinePayments: "Online payment is not available right now. Our team will share other ways to pay.",
    assistant: "The assistant is not available right now.",
    documentUploads: "Document uploads are paused for now. Please try again later.",
  }[key];
}

/** The banner customers see now, or null. */
export function visibleAnnouncement(a: Announcement | null, at: string): { text: string; tone: AnnouncementTone } | null {
  if (!a || !a.active || !a.text.trim()) return null;
  if (a.startsAt && at < a.startsAt) return null;
  if (a.endsAt && at > a.endsAt) return null;
  return { text: a.text.trim(), tone: a.tone };
}

/** No cities listed means every city (as before cities could be set). */
export function cityServed(cities: string[], city: string): boolean {
  return cities.length === 0 || cities.some((c) => sameCity(c, city));
}

export function siteProblems(s: { announcement: Announcement | null; cities: string[] }): string[] {
  const problems: string[] = [];
  const a = s.announcement;
  if (a) {
    if (a.active && a.text.trim().length < 5) problems.push("Announcement: write at least 5 characters, or turn it off.");
    if (a.text.trim().length > 240) problems.push("Announcement: at most 240 characters.");
    if (a.startsAt && a.endsAt && a.endsAt <= a.startsAt) problems.push("Announcement: the end must be after the start.");
  }
  const seen: string[] = [];
  for (const c of s.cities) {
    if (c.trim().length < 2 || c.trim().length > 60) problems.push(`"${c.trim()}": a city needs 2–60 characters.`);
    if (seen.some((x) => sameCity(x, c))) problems.push(`${c.trim()}: listed twice.`);
    seen.push(c);
  }
  return problems;
}
