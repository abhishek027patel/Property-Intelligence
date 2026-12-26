import type { ArchiveInput } from "../../../monolith/src/domain/accounts.ts";
import { ProblemError } from "../../../monolith/src/http/problem.ts";
import type { AccountKind } from "../../../monolith/src/modules/accounts/account-kinds.ts";
import type { Accounts, AccountSource } from "../../../monolith/src/modules/accounts/accounts-module.ts";
import type { AuditRecord } from "../../../monolith/src/platform/audit.ts";
import type { Ask } from "../../../monolith/src/platform/service-kit.ts";
import { findEvery, type AggregateStore } from "../../../monolith/src/platform/store.ts";

export const PEERS = ["inspection", "documents", "gateway"] as const;
export type Audience = "customer" | "vendor";
type Person = { id: string; name: string; email: string | null };

/**
 * What the accounts module asks the rest of the platform. document-service keeps the deletion requests, the properties'
 * owners and the vendors; inspection-service knows who booked. Ids go in the body, never in an address.
 *
 * A deletion for an unused account runs from here, in three questions, so that document-service need not ask back:
 * prepare (what must be kept), our own archive, then carry out.
 */
export const accountSource = (documents: Ask, inspection: Ask, accounts: () => Accounts): AccountSource => ({
  async customers() {
    const [{ ids }, { customers }] = (await Promise.all([documents("GET", "/internal/accounts/owners"), inspection("GET", "/internal/customers")])) as [{ ids: string[] }, { customers: Person[] }];
    const known = new Map<string, Person>(ids.map((id) => [id, { id, name: "Customer", email: null }]));
    for (const c of customers) known.set(c.id, c);
    return [...known.values()];
  },
  async holds({ id, audience }, deleting) {
    return ((await documents("POST", "/internal/accounts/holds", { id, audience, deleting })) as { holds: string[] }).holds;
  },
  async remove(who) {
    const ready = (await documents("POST", "/internal/deletions/prepare", who)) as { done: true } | { done: false; requestId: string; holds: string[]; material: ArchiveInput | null };
    if (ready.done) return;
    let { holds } = ready;
    if (!holds.length) {
      if (ready.material) await accounts().lockAway(who.id, ready.material);
      ({ holds } = (await documents("POST", "/internal/deletions/carry-out", { requestId: ready.requestId })) as { holds: string[] });
    }
    if (holds.length) throw new ProblemError(409, "deletion-on-hold", "Deletion must wait", holds.join(" "));
  },
});

/** Vendors' accounts: the records are document-service's. */
export const vendorKind = (documents: Ask): AccountKind => ({
  audience: "vendor",
  people: async () => ((await documents("GET", "/internal/vendors")) as { people: (Person & { off: boolean })[] }).people,
  close: async (userId, since) => { await documents("POST", "/internal/vendors/dormant", { userId, since }); },
  open: async (userId) => { await documents("POST", "/internal/vendors/dormant", { userId, since: null }); },
});

export type WaitingEntry = { id: string; entry: AuditRecord | null; sent: boolean };

/**
 * The audit log is the gateway's. An entry is saved here first and handed over at once; when the gateway does not answer,
 * it is handed over later. The gateway takes the same entry only once.
 */
export function remoteAudit(gateway: Ask, waiting: AggregateStore<WaitingEntry>) {
  async function hand(id: string, entry: AuditRecord, version: number) {
    await gateway("POST", "/internal/audit", entry);
    await waiting.save(id, { id, entry: null, sent: true }, version);
  }
  return {
    async append(entry: AuditRecord): Promise<void> {
      const { version } = await waiting.save(entry.id, { id: entry.id, entry, sent: false }, 0);
      await hand(entry.id, entry, version).catch(() => console.warn(JSON.stringify({ level: "warn", msg: "audit entry waits", id: entry.id })));
    },
    async sendWaiting(): Promise<void> {
      for (const row of await findEvery(waiting, { sent: false })) if (row.data.entry) await hand(row.id, row.data.entry, row.version);
    },
  };
}
