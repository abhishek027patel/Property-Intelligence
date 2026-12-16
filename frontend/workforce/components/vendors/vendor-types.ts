import type { Vendor, VendorStates } from "@pi/domain/vendors";

/** A vendor as the staff API returns it: the record plus its five separate states. */
export type VendorRow = Vendor & { states: VendorStates };

/** One line per state, never merged into a single badge (SSOT 37). */
export function stateSummary(s: VendorStates): { label: string; value: string; ok: boolean }[] {
  return [
    { label: "Registered", value: "Yes", ok: true },
    { label: "Verified", value: s.verified.yes ? "Business checked" : "Not checked", ok: s.verified.yes },
    { label: "Professionally licensed", value: s.licensed.categories.length ? s.licensed.categories.join(", ") : s.licensed.expired.length ? `Expired: ${s.licensed.expired.join(", ")}` : "No licence on record", ok: s.licensed.categories.length > 0 },
    { label: "Platform approved", value: s.platformApproved.suspended ? "Suspended" : s.platformApproved.yes ? "Approved" : "Not approved", ok: s.platformApproved.yes },
    { label: "Historically verified", value: `${s.historicallyVerified.confirmedCompletions} of ${s.historicallyVerified.needed} confirmed jobs`, ok: s.historicallyVerified.yes },
  ];
}
