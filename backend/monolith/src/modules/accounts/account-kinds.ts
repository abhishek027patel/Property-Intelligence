import type { ArchiveInput, Audience } from "../../domain/accounts.ts";
import type { DeletionPlan } from "../../domain/privacy.ts";
import { enabledChangeProblem } from "../../domain/staff.ts";
import { erasedVendor, vendorAccountHolds, vendorDeletionPlan, type Project, type Quote, type Vendor } from "../../domain/vendors.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import type { StaffDirectory } from "../../platform/staff-directory.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import type { PartnerFile } from "../vendors/vendors-module.ts";

/** What differs between a vendor's and a staff member's account. Ids here are those of the sign-in service, without the prefix. */
export type AccountKind = {
  audience: Exclude<Audience, "customer">;
  /** Everybody with such an account; `off` when it is already closed elsewhere. Null when the list cannot be had now. */
  people(): Promise<{ id: string; name: string; email: string | null; off: boolean }[] | null>;
  /** Staff only: a vendor's reasons come with the deletion plan (AccountSource). */
  holds?(id: string): Promise<string[]>;
  close(id: string, at: string): Promise<void>;
  open(id: string): Promise<void>;
};

const indiaDay = (at: string) => new Date(Date.parse(at) + 5.5 * 3_600_000).toISOString().slice(0, 10);

export type VendorAccountDeps = {
  vendors: AggregateStore<Vendor>; projects: AggregateStore<Project>; quotes: AggregateStore<Quote>; files: AggregateStore<PartnerFile>;
  storage: ObjectStorage; now: () => string;
};

export function vendorAccounts(deps: VendorAccountDeps): AccountKind {
  const setDormant = async (userId: string, dormantSince: string | null) => {
    const v = await vendorOf(deps, userId);
    if (v && (v.data.dormantSince ?? null) !== dormantSince) await deps.vendors.save(v.id, { ...v.data, dormantSince }, v.version);
  };
  return {
    audience: "vendor",
    people: async () => (await findEvery(deps.vendors, {})).filter((v) => !v.data.deletedAt).map(({ data: v }) => ({ id: v.userId, name: v.contactName, email: v.email, off: Boolean(v.dormantSince) })),
    close: setDormant,
    open: (id) => setDormant(id, null),
  };
}

const vendorOf = async (deps: Pick<VendorAccountDeps, "vendors">, userId: string) => (await deps.vendors.find({ userId }, { limit: 1 }))[0] ?? null;

/** Deleting a vendor's account, asked for or because nobody used it. */
export function vendorPrivacy(deps: VendorAccountDeps) {
  const uploads = (vendorId: string) => findEvery(deps.files, { vendorId, purpose: "credential" });
  return {
    async holds(userId: string, deleting: boolean): Promise<string[]> {
      const v = await vendorOf(deps, userId);
      if (!v) return [];
      const [projects, quotes] = await Promise.all([findEvery(deps.projects, { vendorId: v.id }), findEvery(deps.quotes, { vendorId: v.id, status: "SUBMITTED" })]);
      return vendorAccountHolds(projects.map((p) => p.data), quotes.map((q) => q.data), indiaDay(deps.now()), deleting);
    },
    /** What must be kept of the vendor for a while. Null: they never registered a business, or it is erased. */
    async material(userId: string, requestId: string): Promise<ArchiveInput | null> {
      const v = (await vendorOf(deps, userId))?.data;
      return v ? { requestId, name: v.contactName, email: v.email, phone: v.phone, business: { vendorId: v.id, name: v.businessName, gstin: v.gstin, cities: v.cities }, bookings: [], properties: [], payments: [] } : null;
    },
    /** What we hold of the vendor. A customer's name and contact details in a project are not the vendor's own data and stay out. */
    async export(userId: string) {
      const v = await vendorOf(deps, userId);
      const [projects, quotes, files] = v ? await Promise.all([findEvery(deps.projects, { vendorId: v.id }), findEvery(deps.quotes, { vendorId: v.id }), findEvery(deps.files, { vendorId: v.id })]) : [[], [], []];
      return {
        business: v?.data ?? null,
        quotes: quotes.map((q) => q.data),
        projects: projects.map(({ data: { customerId: _id, customerContact: _contact, ...own } }) => own),
        files: files.map((f) => f.data).filter((f) => f.stored).map((f) => ({ id: f.id, purpose: f.purpose, fileName: f.fileName, uploadedAt: f.uploadedAt })),
      };
    },
    known: async (userId: string) => (await vendorOf(deps, userId)) !== null,
    async plan(userId: string): Promise<DeletionPlan> {
      const v = await vendorOf(deps, userId);
      const [projects, quotes, files] = v ? await Promise.all([findEvery(deps.projects, { vendorId: v.id }), findEvery(deps.quotes, { vendorId: v.id }), uploads(v.id)]) : [[], [], []];
      return vendorDeletionPlan(v?.data ?? null, projects.map((p) => p.data), quotes.map((q) => q.data), files.filter((f) => !f.data.clearedAt).length, indiaDay(deps.now()));
    },
    /** Safe to run again. */
    async erase(userId: string): Promise<void> {
      const v = await vendorOf(deps, userId), at = deps.now();
      if (!v) return; // never registered a business, or erased in an earlier try
      // Invoices and completion photos belong to the customer's project and stay.
      for (const f of await uploads(v.id)) {
        if (f.data.clearedAt) continue;
        await deps.storage.delete(f.data.objectKey);
        await deps.files.save(f.id, { ...f.data, fileName: "Deleted file", stored: false, clearedAt: at }, f.version);
      }
      await deps.vendors.save(v.id, erasedVendor(v.data, at), v.version);
    },
  };
}
export type VendorPrivacy = ReturnType<typeof vendorPrivacy>;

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
