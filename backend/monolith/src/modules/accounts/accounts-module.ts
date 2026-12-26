import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import {
  accountKey, addNotice, archivePerson, audienceOf, deactivated, deletedAccount, eraseDue, heldAccount, mailSent, newAccount, nextStageOn, nextStep, seenAccount,
  type Account, type AccountRules, type AccountStep, type ArchivedPayment, type ArchivedPerson, type Audience,
} from "../../domain/accounts.ts";
import { isStaff } from "../../domain/access.ts";
import type { OpsJob } from "../../domain/operations.ts";
import type { DeletionRequest } from "../../domain/privacy.ts";
import { param, parse, requirePermission, type Actor } from "../../http/middleware.ts";
import { pageParams, setNextCursor } from "../../http/paging.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail, type AuditLog } from "../../platform/audit.ts";
import type { Notifier } from "../../platform/integrations.ts";
import { findEvery, type AggregateStore, type Stored } from "../../platform/store.ts";
import type { PaymentRecord } from "../payments/payments-module.ts";
import type { PropertyRecord } from "../property/property-module.ts";
import type { AccountKind } from "./account-kinds.ts";
import { accountMail } from "./account-mails.ts";

/**
 * Accounts nobody uses, and the locked archive (accounts.ts has the rules). Off unless ACCOUNT_LIFECYCLE_ENABLED=true: then
 * nothing is recorded, sent or deactivated, and a deletion works as before.
 *
 * Every step is saved with the record's version before anything is done, so of several copies of the API one does it, and
 * a customer who signs in at that moment wins.
 */

export type AccountDeps = {
  rules: AccountRules;
  accounts: AggregateStore<Account>;
  archive: AggregateStore<ArchivedPerson>;
  requests: AggregateStore<DeletionRequest>;
  jobs: AggregateStore<OpsJob>;
  properties: AggregateStore<PropertyRecord>;
  payments: AggregateStore<PaymentRecord>;
  audit: AuditLog;
  /** Sends e-mail and says so when it could not; null when no provider is connected. */
  email: Notifier | null;
  /** Where each signs in. */
  appUrls: Record<Audience, string>;
  /** Vendors and staff (account-kinds.ts). Customers are this module's own. */
  kinds?: AccountKind[];
  /** Until when a pass or yearly plan is paid. The platform sells none yet; without this nobody has one. */
  paidUntil?: (customerId: string) => Promise<string | null>;
  now?: () => Date;
};

/** What the privacy module does for this one; given later, because each needs the other. */
export type AccountActions = { holds: (customerId: string) => Promise<string[]>; erase: (requestId: string, by: string) => Promise<unknown> };

const SENDING_LEASE_MS = 60 * 60 * 1000;
/** The address of a deleted customer is kept for the last message, but not for ever. */
const LAST_MESSAGE_DAYS = 30;
const EVERY_MS = 10 * 60 * 1000;
const SWEEP_EVERY_MS = 6 * 60 * 60 * 1000;
const openSchema = z.object({ reason: z.string().trim().min(10).max(500) });

const isConflict = (e: unknown) => e instanceof ProblemError && e.status === 409;
const log = (level: "info" | "error", msg: string, more: object = {}) => { if (process.env.NODE_ENV !== "test") console[level === "error" ? "error" : "log"](JSON.stringify({ level, msg, ...more })); };

export function createAccounts(deps: AccountDeps) {
  const { accounts, archive, rules } = deps;
  const now = () => (deps.now?.() ?? new Date()).toISOString();
  let actions: AccountActions | null = null;
  const seenToday = new Map<string, string>();
  let started = false;

  const kindOf = (a: Account): AccountKind | null => {
    const audience = audienceOf(a);
    return deps.kinds?.find((k) => k.audience === audience) ?? null;
  };
  /** The sign-in service's own id. */
  const bare = (a: Account) => (audienceOf(a) === "customer" ? a.id : a.id.slice(audienceOf(a).length + 1));

  const note = (action: string, a: Account, after: unknown = null) =>
    deps.audit.append({ id: randomUUID(), at: now(), actorId: "system", actorName: "Automatic", action, entityType: audienceOf(a), entityId: bare(a), before: null, after, correlationId: null });

  /** Saves, or says that somebody else changed the record first. */
  async function save(row: Stored<Account>, data: Account): Promise<Stored<Account> | null> {
    try {
      return await accounts.save(row.id, data, row.version);
    } catch (e) {
      if (isConflict(e)) return null;
      throw e;
    }
  }

  async function seen(who: { id: string; audience?: Audience; name: string; email: string | null }): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await accounts.get(who.id), at = now();
      const next = row ? seenAccount(row.data, { ...who, at }) : newAccount({ ...who, at });
      if (!next) return;
      if (await save(row ?? { id: who.id, version: 0, data: next }, next)) {
        if (row?.data.state === "DEACTIVATED") {
          await note("Account opened again by signing in", next);
          if (audienceOf(next) === "vendor") await kindOf(next)?.open(bare(next)); // if this fails, the next check sees it
        }
        return;
      }
    }
  }

  /** Called for every signed-in request; writes once a day. Never holds up or fails the request. */
  function visit(actor: Actor): void {
    const audience: Audience | null = actor.system ? null : isStaff(actor.roles) ? "staff" : actor.roles.includes("vendor") ? "vendor" : actor.roles.includes("customer") ? "customer" : null;
    if (!audience || (audience !== "customer" && !deps.kinds?.some((k) => k.audience === audience))) return;
    const id = accountKey(audience, actor.id);
    const day = now().slice(0, 10);
    if (seenToday.get(id) === day) return;
    if (seenToday.size > 50_000) seenToday.clear();
    seenToday.set(id, day);
    seen({ id, audience, name: actor.name, email: actor.email ?? null }).catch((error: unknown) => {
      seenToday.delete(id);
      log("error", "sign-in not recorded; will retry", { error: String(error) });
    });
  }

  /** Customers from before this was switched on: their time starts today. */
  async function addKnownCustomers(): Promise<number> {
    const known = new Map<string, { name: string; email: string | null }>();
    for (const p of await findEvery(deps.properties, {})) if (p.data.createdBy) known.set(p.data.createdBy, { name: "Customer", email: null });
    for (const j of (await findEvery(deps.jobs, {})).map((x) => x.data).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))) {
      if (j.customerId) known.set(j.customerId, { name: j.customerName, email: j.customerEmail ?? known.get(j.customerId)?.email ?? null });
    }
    const ids = [...known.keys()].filter((id) => !id.startsWith("deleted:")), there = await accounts.existing(ids);
    let added = 0;
    for (const id of ids) if (!there.has(id) && (await save({ id, version: 0, data: null as never }, newAccount({ id, ...known.get(id)!, at: now() })))) added++;
    return added;
  }

  /**
   * Vendors and staff are compared with their own lists each time: new ones are added, one that was opened elsewhere
   * (by an admin in Keycloak) starts again, one that is gone keeps no name here.
   */
  async function compareWith(kind: AccountKind): Promise<Set<string>> {
    const people = await kind.people(), closed = new Set<string>();
    if (!people) return closed;
    const listed = new Set(people.map((p) => accountKey(kind.audience, p.id)));
    for (const p of people) {
      const id = accountKey(kind.audience, p.id), row = await accounts.get(id);
      if (p.off) closed.add(id);
      if (!row) await save({ id, version: 0, data: null as never }, newAccount({ id, audience: kind.audience, name: p.name, email: p.email, at: now() }));
      else if (row.data.state === "DEACTIVATED" && !p.off) {
        // Staff: an admin opened it. A vendor's record is ours, so the account decides.
        if (kind.audience === "vendor") await kind.close(p.id, row.data.deactivatedAt ?? now());
        else await save(row, { ...newAccount({ id, audience: kind.audience, name: p.name, email: p.email, at: now() }), mails: row.data.mails });
      } else if (row.data.state === "ACTIVE" && p.off && kind.audience === "vendor") await kind.open(p.id);
      else if (row.data.state === "ACTIVE" && p.email && row.data.email !== p.email) await save(row, { ...row.data, email: p.email });
    }
    if (kind.audience === "staff" && people.length) {
      for (const row of await findEvery(accounts, { audience: "staff" })) if (row.data.state !== "DELETED" && !listed.has(row.id)) await save(row, deletedAccount({ ...row.data, email: null }, now()));
    }
    return closed;
  }

  async function holdsOf(a: Account, deleting: boolean): Promise<string[]> {
    const customerId = a.id, kind = kindOf(a);
    if (audienceOf(a) !== "customer") return kind ? kind.holds(bare(a), deleting) : ["This kind of account is not looked after here."];
    const until = await deps.paidUntil?.(customerId), holds = until && until > now() ? [`A paid plan runs until ${until.slice(0, 10)}.`] : [];
    const own = (await deps.requests.find({ customerId, status: "RECEIVED" })).some((r) => r.data.source !== "INACTIVITY");
    return [...holds, ...(own ? ["The customer asked for deletion; staff carry it out."] : []), ...(await actions!.holds(customerId))];
  }

  async function send(row: Stored<Account>, step: Extract<AccountStep, { do: "NOTIFY" | "WARN" }>): Promise<Stored<Account> | null> {
    const a = row.data;
    const fail = async (from: Stored<Account>, problem: string) => { if (from.data.problem !== problem || from.data.sendingSince) await save(from, { ...from.data, sendingSince: null, problem, needsAttention: true }); return null; };
    if (!deps.email) return fail(row, "E-mail is not connected, so this person cannot be told.");
    if (!a.email) return fail(row, "No e-mail address is known, so this person cannot be told.");
    const claimed = await save(row, { ...a, sendingSince: now() });
    if (!claimed) return null;
    try {
      await deps.email.send(accountMail(step, { audience: audienceOf(a), name: a.name, email: a.email, deactivated: a.state === "DEACTIVATED" }, rules, deps.appUrls[audienceOf(a)]));
    } catch (error) {
      log("error", "account e-mail not sent; will retry", { step: step.do, error: String(error) });
      return fail(claimed, "The e-mail could not be sent. It is tried again.");
    }
    return save(claimed, mailSent(claimed.data, step, now()));
  }

  async function remove(row: Stored<Account>): Promise<void> {
    const customerId = row.id, claimed = await save(row, { ...row.data, state: "DELETING", sendingSince: now() });
    if (!claimed) return;
    const kind = kindOf(row.data);
    if (kind) {
      const at = now();
      await kind.erase?.(row.data, bare(row.data), at);
      await note("Account deleted: not used", row.data);
      return markDeleted(row.id);
    }
    // Stopped between the last two saves: everything is erased, only the account does not say so yet.
    if ((await deps.requests.find({ customerId, status: "COMPLETED" })).some((r) => (r.data.closedAt ?? "") >= row.data.lastSeenAt)) return markDeleted(customerId);
    const [open] = await deps.requests.find({ customerId, status: "RECEIVED" });
    const request: DeletionRequest = open?.data ?? {
      id: `DEL-${randomUUID().slice(0, 8).toUpperCase()}`, customerId, customerName: row.data.name, reason: `Nobody has signed in since ${row.data.lastSeenAt.slice(0, 10)}.`,
      status: "RECEIVED", requestedAt: now(), closedAt: null, closedBy: null, outcome: null, source: "INACTIVITY",
    };
    if (!open) await deps.requests.save(request.id, request, 0);
    try {
      await actions!.erase(request.id, "Automatic");
    } catch (e) {
      // Something was opened a moment ago. Anything else is tried again.
      if (e instanceof ProblemError && e.code === "deletion-on-hold") return void (await save(claimed, heldAccount({ ...claimed.data, state: "DEACTIVATED" }, e.message)));
      throw e;
    }
    await note("Account deleted: not used", row.data, { requestId: request.id });
  }

  /** Does what is due for one account. */
  async function work(first: Stored<Account>, closed: Set<string>): Promise<void> {
    let row: Stored<Account> | null = first;
    let checked = false;
    while (row) {
      const a: Account = row.data;
      if (a.sendingSince && Date.parse(now()) - Date.parse(a.sendingSince) < SENDING_LEASE_MS) return;
      if (a.state === "DELETING") return remove(row); // a copy of the API stopped half-way; every part can be done again
      if (a.state === "DELETED" && a.email && a.deletedAt && Date.parse(now()) - Date.parse(a.deletedAt) > LAST_MESSAGE_DAYS * 86_400_000) return void (await save(row, { ...a, email: null, notices: [], mailWaiting: false, problem: null, needsAttention: false }));
      const step = nextStep(a, rules, now());
      if (!step) return;
      // Disabled by an admin, not by us: nothing to say to this person.
      if (audienceOf(a) === "staff" && a.state === "ACTIVE" && closed.has(a.id) && step.do !== "DEACTIVATE") return;
      if (step.do !== "NOTIFY" && !checked) {
        const holds = step.do === "DEACTIVATE" && audienceOf(a) === "staff" && closed.has(a.id) ? [] : await holdsOf(a, a.state === "DEACTIVATED"), problem = holds.join(" ");
        if (holds.length) return void (a.problem !== problem || a.warned.length ? await save(row, heldAccount(a, problem)) : null);
        checked = true;
      }
      if (step.do === "NOTIFY" || step.do === "WARN") row = await send(row, step);
      else if (step.do === "DELETE") return remove(row);
      else {
        const kind = kindOf(a), at = now();
        // Closed first: an account that says it is closed and is not would be the worse mistake.
        await kind?.close(bare(a), at);
        const saved: Stored<Account> | null = await save(row, deactivated(a, at));
        if (!saved) await kind?.open(bare(a)); // signed in at this very moment
        else await note(audienceOf(a) === "staff" ? "Staff account locked: not used" : "Account deactivated: not used", a, { lastSeenAt: a.lastSeenAt });
        row = saved;
      }
    }
  }

  async function each(rows: Stored<Account>[], closed = new Set<string>()): Promise<void> {
    for (const row of rows) {
      try {
        await work(row, closed);
      } catch (error) {
        log("error", "account step failed; will retry", { error: String(error) }); // one account does not hold up the others
      }
    }
  }

  async function sweepArchive(): Promise<number> {
    let erased = 0;
    for (const row of await findEvery(archive, { status: "LOCKED" })) {
      const next = eraseDue(row.data, now());
      if (!next) continue;
      try {
        await archive.save(row.id, next, row.version);
        erased++;
        await deps.audit.append({ id: randomUUID(), at: now(), actorId: "system", actorName: "Automatic", action: next.status === "ERASED" ? "Archive erased" : "Archive: part erased", entityType: "archive", entityId: row.id, before: null, after: { details: next.details !== null, billing: next.billing !== null }, correlationId: null });
      } catch (e) {
        if (!isConflict(e)) throw e;
      }
    }
    return erased;
  }

  /** Messages that wait. */
  const sendWaiting = async () => each(await findEvery(accounts, { mailWaiting: true }));

  /** Everything that is due today. */
  async function sweep(): Promise<void> {
    if (!started) {
      const added = await addKnownCustomers();
      started = true;
      if (added) log("info", "accounts added", { count: added });
    }
    const closed = new Set<string>(), unknown = new Set<Audience>();
    for (const kind of deps.kinds ?? []) {
      try {
        for (const id of await compareWith(kind)) closed.add(id);
      } catch (error) {
        unknown.add(kind.audience); // Keycloak is away: leave these accounts for the next time
        log("error", "accounts not compared; will retry", { audience: kind.audience, error: String(error) });
      }
    }
    for (const state of ["DELETING", "DEACTIVATED", "ACTIVE"] as const) await each((await findEvery(accounts, { state })).filter((r) => !unknown.has(audienceOf(r.data))), closed);
    await sweepArchive();
  }

  /** Puts what must be kept into the archive. First, before anything is erased; run again, the first copy stays. */
  async function lockAway(requestId: string, customerId: string): Promise<void> {
    const id = `ARC-${requestId}`;
    if (await archive.get(id)) return;
    const [jobs, properties, account] = await Promise.all([findEvery(deps.jobs, { customerId }), findEvery(deps.properties, { createdBy: customerId }), accounts.get(customerId)]);
    const bookings = jobs.map(({ data: j }) => ({ jobId: j.id, name: j.customerName, email: j.customerEmail ?? null, phone: j.customerPhone ?? null, accessContact: j.accessContact ?? "" }));
    const payments: ArchivedPayment[] = (await Promise.all(jobs.map((j) => findEvery(deps.payments, { jobId: j.id })))).flat().map(({ data: p }) => ({ id: p.id, jobId: p.jobId, kind: p.kind, amountInr: p.amountInr, recordedAt: p.recordedAt }));
    const name = account?.data.name ?? jobs.at(-1)?.data.customerName ?? "Customer";
    await archive.save(id, archivePerson({ requestId, name, email: account?.data.email ?? null, bookings, payments, properties: properties.map(({ data: p }) => ({ id: p.id, address: p.source })) }, rules, now()), 0);
  }

  async function markDeleted(customerId: string): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await accounts.get(customerId);
      if (!row || row.data.state === "DELETED" || (await save(row, deletedAccount(row.data, now())))) return;
    }
  }

  /** The customer asked for deletion: tell them that we have it. */
  async function askedForDeletion(who: { id: string; name: string; email: string | null }): Promise<void> {
    await seen(who);
    const row = await accounts.get(who.id);
    if (row) await save(row, addNotice(row.data, "DELETION_REQUESTED"));
  }

  const view = (a: Account) => ({ id: a.id, audience: audienceOf(a), name: a.name, state: a.state, lastSeenAt: a.lastSeenAt, deactivatedAt: a.deactivatedAt, nextOn: nextStageOn(a, rules), problem: a.problem, mails: a.mails });

  return {
    rules, visit, seen, sweep, sendWaiting, lockAway, markDeleted, askedForDeletion, view,
    connect(a: AccountActions) { actions = a; },
    /** A few minutes after the start, then messages every ten minutes and the rest every six hours. */
    start(): () => void {
      let last = 0, running = false;
      const run = async () => {
        if (running) return;
        running = true;
        try {
          if (Date.now() - last >= SWEEP_EVERY_MS) { await sweep(); last = Date.now(); }
          await sendWaiting();
        } catch (error) {
          log("error", "account check failed; will retry", { error: String(error) });
        } finally {
          running = false;
        }
      };
      const first = setTimeout(() => void run(), 3 * 60 * 1000).unref(), timer = setInterval(() => void run(), EVERY_MS).unref();
      return () => { clearTimeout(first); clearInterval(timer); };
    },
  };
}
export type Accounts = ReturnType<typeof createAccounts>;

export function accountsRouter(deps: { accounts: AggregateStore<Account>; archive: AggregateStore<ArchivedPerson>; service: Accounts | null; emailConnected: boolean }) {
  const router = Router();

  /** Accounts that staff should know of: deactivated ones, and those whose next step cannot be taken. */
  router.get("/v1/admin/accounts", requirePermission("privacy.manage"), async (req, res) => {
    const { service } = deps;
    if (!service) return void res.json({ enabled: false, emailConnected: deps.emailConnected, rules: null, accounts: [] });
    const page = pageParams(req), rows = await deps.accounts.find(req.query.show === "deactivated" ? { state: "DEACTIVATED" } : { needsAttention: true }, page);
    setNextCursor(res, rows, page);
    res.json({ enabled: true, emailConnected: deps.emailConnected, rules: service.rules, accounts: rows.map((r) => service.view(r.data)) });
  });

  /** What is in the archive, without any personal details. */
  router.get("/v1/admin/privacy/archive", requirePermission("privacy.archive"), async (req, res) => {
    const page = pageParams(req), rows = await deps.archive.find({ status: "LOCKED" }, page);
    setNextCursor(res, rows, page);
    res.json(rows.map(({ data: a }) => ({ id: a.id, requestId: a.requestId, createdAt: a.createdAt, detailsUntil: a.details && a.detailsUntil, billingUntil: a.billing && a.billingUntil, views: a.views })));
  });

  /** Opens one. Who looked and why is saved before anything is shown. */
  router.post("/v1/admin/privacy/archive/:archiveId/open", requirePermission("privacy.archive"), async (req, res) => {
    const actor = res.locals.actor as Actor, id = param(req, "archiveId"), { reason } = parse(openSchema, req.body);
    const row = await deps.archive.get(id);
    if (!row || row.data.status === "ERASED") throw notFound(`Archive ${id}`);
    const saved = await deps.archive.save(id, { ...row.data, views: [...row.data.views, { at: new Date().toISOString(), byId: actor.id, by: actor.name, reason }] }, row.version);
    auditDetail(res, { action: "Locked archive opened", entityType: "archive", entityId: id, after: { reason } });
    res.setHeader("cache-control", "no-store");
    res.json(saved.data);
  });

  return router;
}
