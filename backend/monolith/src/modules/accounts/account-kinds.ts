import { archivePerson, type Account, type AccountRules, type ArchivedPerson, type Audience } from "../../domain/accounts.ts";
import { enabledChangeProblem } from "../../domain/staff.ts";
import { erasedVendor, vendorAccountHolds, type Project, type Quote, type Vendor } from "../../domain/vendors.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import type { StaffDirectory } from "../../platform/staff-directory.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import type { PartnerFile } from "../vendors/vendors-module.ts";

/** What differs between a vendor's and a staff member's account. Ids here are those of the sign-in service, without the prefix. */
export type AccountKind = {
  audience: Exclude<Audience, "customer">;
  /** Everybody with such an account; `off` when it is already closed elsewhere. Null when the list cannot be had now. */
  people(): Promise<{ id: string; name: string; email: string | null; off: boolean }[] | null>;
  holds(id: string, deleting: boolean): Promise<string[]>;
  close(id: string, at: string): Promise<void>;
  open(id: string): Promise<void>;
  /** Moves what must be kept into the archive and erases the rest. Safe to run again. Staff accounts are never deleted. */
  erase?(account: Account, id: string, at: string): Promise<void>;
};

const indiaDay = (at: string) => new Date(Date.parse(at) + 5.5 * 3_600_000).toISOString().slice(0, 10);

export function vendorAccounts(deps: {
  rules: AccountRules; vendors: AggregateStore<Vendor>; projects: AggregateStore<Project>; quotes: AggregateStore<Quote>; files: AggregateStore<PartnerFile>;
  archive: AggregateStore<ArchivedPerson>; storage: ObjectStorage; now: () => string;
}): AccountKind {
  const mine = async (userId: string) => (await deps.vendors.find({ userId }, { limit: 1 }))[0] ?? null;
  const setDormant = async (userId: string, dormantSince: string | null) => {
    const v = await mine(userId);
    if (v && (v.data.dormantSince ?? null) !== dormantSince) await deps.vendors.save(v.id, { ...v.data, dormantSince }, v.version);
  };
  return {
    audience: "vendor",
    people: async () => (await findEvery(deps.vendors, {})).filter((v) => !v.data.deletedAt).map(({ data: v }) => ({ id: v.userId, name: v.contactName, email: v.email, off: Boolean(v.dormantSince) })),
    async holds(id, deleting) {
      const v = await mine(id);
      if (!v) return [];
      const [projects, quotes] = await Promise.all([findEvery(deps.projects, { vendorId: v.id }), findEvery(deps.quotes, { vendorId: v.id, status: "SUBMITTED" })]);
      return vendorAccountHolds(projects.map((p) => p.data), quotes.map((q) => q.data), indiaDay(deps.now()), deleting);
    },
    close: setDormant,
    open: (id) => setDormant(id, null),
    async erase(account, id, at) {
      const v = await mine(id);
      if (!v) return; // never registered a business, or erased in an earlier try
      const key = `ARC-${v.id}`;
      if (!(await deps.archive.get(key))) {
        const { businessName: name, gstin, cities, phone, contactName, email } = v.data;
        await deps.archive.save(key, archivePerson({ requestId: v.id, name: contactName, email: email ?? account.email, phone, business: { vendorId: v.id, name, gstin, cities }, bookings: [], properties: [], payments: [] }, deps.rules, at), 0);
      }
      // Invoices and completion photos belong to the customer's project and stay.
      for (const f of await findEvery(deps.files, { vendorId: v.id, purpose: "credential" })) {
        if (f.data.clearedAt) continue;
        await deps.storage.delete(f.data.objectKey);
        await deps.files.save(f.id, { ...f.data, fileName: "Deleted file", stored: false, clearedAt: at }, f.version);
      }
      await deps.vendors.save(v.id, erasedVendor(v.data, at), v.version);
    },
  };
}

/** Staff accounts live in Keycloak, and so does the lock. An admin opens an account again on the Staff page. */
export function staffAccounts(directory: StaffDirectory): AccountKind {
  return {
    audience: "staff",
    people: async () => (directory.configured ? (await directory.list()).map((a) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`.trim() || a.email, email: a.email, off: !a.enabled })) : null),
    async holds(id) {
      if (!directory.configured) return ["Staff accounts are not connected to Keycloak, so this account cannot be locked."];
      const problem = enabledChangeProblem(await directory.list(), "", id, false);
      return problem ? [problem] : [];
    },
    close: (id) => directory.setEnabled(id, false),
    open: (id) => directory.setEnabled(id, true),
  };
}
