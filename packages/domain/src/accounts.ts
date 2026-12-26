/**
 * What happens to an account nobody uses (owner, 26 Dec 2026): deactivated after 90 days without a sign-in, deleted a
 * year after that, and what must be kept goes into a locked archive until it is erased for good.
 *
 * - Nothing happens without its warnings: the date in an e-mail is kept, and moves on when an e-mail went out late.
 * - Signing in starts everything again.
 * - While something is open for the person (a booking, a case, a paid plan), nothing is sent and nothing happens.
 * - Billing records are kept for whole financial years (India: April to March); everything else for a fixed time.
 *
 * Vendors: the same; a deactivated vendor gets no leads, and a vendor whose warranty still runs is not deleted.
 * Staff: locked after the same 90 days, because they can see customers' data. Only an admin opens the account again, and
 * it is never deleted by itself: names of staff belong to the reports and the audit log.
 *
 * The periods are settings: a lawyer has yet to confirm them.
 */
export type AccountRules = {
  /** Days without a sign-in until the account is deactivated. */
  inactiveDays: number;
  /** Days an account stays deactivated until it is deleted. */
  deleteAfterDays: number;
  /** Days that name, contact details and address stay in the locked archive after deletion. */
  archiveDays: number;
  /** Whole financial years that billing records keep the person's name and contact details. */
  billingYears: number;
};

export const ACCOUNT_RULES: AccountRules = { inactiveDays: 90, deleteAfterDays: 365, archiveDays: 365, billingYears: 8 };

/** Days before the date on which each warning goes out. The first is also the least time anybody gets. */
export const DEACTIVATION_WARNINGS = [30, 7] as const;
export const DELETION_WARNINGS = [30, 7, 2] as const;

export function accountRuleProblems(r: AccountRules): string[] {
  const whole = (v: number, from: number, to: number) => Number.isInteger(v) && v >= from && v <= to;
  const problems: string[] = [];
  if (!whole(r.inactiveDays, 60, 3650)) problems.push("Days until an account is deactivated: 60 to 3650.");
  if (!whole(r.deleteAfterDays, 60, 3650)) problems.push("Days until a deactivated account is deleted: 60 to 3650.");
  if (!whole(r.archiveDays, 365, 3650)) problems.push("Days in the locked archive: 365 to 3650.");
  if (!whole(r.billingYears, 8, 20)) problems.push("Financial years for billing records: 8 to 20.");
  return problems;
}

/** DELETING: being carried out now; signing in at this moment no longer stops it. */
export type AccountState = "ACTIVE" | "DEACTIVATED" | "DELETING" | "DELETED";
/** Messages that say what has happened. They wait here until they were sent. */
export type AccountNotice = "DEACTIVATED" | "DELETION_REQUESTED" | "DELETED";
export type AccountMail = AccountNotice | "DEACTIVATION_WARNING" | "DELETION_WARNING";

/** Whose account it is. Each has a sign-in service of its own, so ids of vendors and staff carry a prefix. */
export type Audience = "customer" | "vendor" | "staff";
export const accountKey = (audience: Audience, id: string) => (audience === "customer" ? id : `${audience}:${id}`);

export type Account = {
  /** The sign-in service's id of the person (accountKey). */
  id: string;
  /** Missing: a customer. */
  audience?: Audience;
  name: string;
  email: string | null;
  state: AccountState;
  lastSeenAt: string;
  deactivatedAt: string | null;
  deletedAt: string | null;
  /** The date the last warning named; null until a warning was sent. */
  endsOn: string | null;
  /** Warnings sent for that date, as days before it. */
  warned: number[];
  notices: AccountNotice[];
  /** Notices are waiting (a field of its own, so that they can be looked up). */
  mailWaiting: boolean;
  /** One copy of the API is sending an e-mail since then. */
  sendingSince: string | null;
  /** Why the next step cannot be taken, for staff. */
  problem: string | null;
  needsAttention: boolean;
  /** What was sent and when; never what it said. */
  mails: { kind: AccountMail; at: string }[];
};

const DAY = 86_400_000;
const plus = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString();

export const audienceOf = (a: Account): Audience => a.audience ?? "customer";

export function newAccount(p: { id: string; audience?: Audience; name: string; email: string | null; at: string }): Account {
  return {
    id: p.id, ...(p.audience && p.audience !== "customer" ? { audience: p.audience } : {}), name: p.name, email: p.email, state: "ACTIVE", lastSeenAt: p.at, deactivatedAt: null, deletedAt: null, endsOn: null, warned: [],
    notices: [], mailWaiting: false, sendingSince: null, problem: null, needsAttention: false, mails: [],
  };
}

/** The person signed in: the account is open again and the time starts anew. Null while it is being deleted. */
export function seenAccount(a: Account, p: { name: string; email: string | null; at: string }): Account | null {
  if (a.state === "DELETING") return null;
  // A page that was still open when the account was deleted is not somebody coming back.
  if (a.state === "DELETED") return a.deletedAt && Date.parse(p.at) - Date.parse(a.deletedAt) < DAY ? null : newAccount({ id: a.id, audience: audienceOf(a), ...p });
  // A locked member of staff may still have a page open; only an admin opens the account again.
  if (a.state === "DEACTIVATED" && audienceOf(a) === "staff" && Date.parse(p.at) - Date.parse(a.deactivatedAt ?? p.at) < DAY / 24) return null;
  const notices = a.notices.filter((n) => n !== "DEACTIVATED");
  return { ...a, name: p.name, email: p.email ?? a.email, state: "ACTIVE", lastSeenAt: p.at, deactivatedAt: null, endsOn: null, warned: [], notices, mailWaiting: notices.length > 0, problem: null, needsAttention: false };
}

export type AccountStep = { do: "NOTIFY"; notice: AccountNotice } | { do: "WARN"; daysBefore: number; on: string } | { do: "DEACTIVATE" } | { do: "DELETE" };

/** When the account's next stage begins, as things stand. */
export function nextStageOn(a: Account, rules: AccountRules): string | null {
  if (a.state === "DEACTIVATED" && audienceOf(a) === "staff") return null;
  const planned = a.state === "ACTIVE" ? plus(a.lastSeenAt, rules.inactiveDays) : a.state === "DEACTIVATED" && a.deactivatedAt ? plus(a.deactivatedAt, rules.deleteAfterDays) : null;
  return planned && a.endsOn && a.endsOn > planned ? a.endsOn : planned;
}

/** The one thing to do for this account now, or null. */
export function nextStep(a: Account, rules: AccountRules, now: string): AccountStep | null {
  const [notice] = a.notices;
  if (notice) return { do: "NOTIFY", notice };
  const on = nextStageOn(a, rules);
  if (!on) return null;
  const warnings: readonly number[] = a.state === "ACTIVE" ? DEACTIVATION_WARNINGS : DELETION_WARNINGS;
  const next = warnings.find((d) => !a.warned.includes(d));
  if (next !== undefined) {
    if (now < plus(on, -next)) return null;
    // Late: whoever is warned gets the full time from today.
    const least = plus(now, next);
    return { do: "WARN", daysBefore: next, on: least > on ? least : on };
  }
  return now >= on ? { do: a.state === "ACTIVE" ? "DEACTIVATE" : "DELETE" } : null;
}

const noted = (a: Account, kind: AccountMail, at: string): Account => ({ ...a, sendingSince: null, problem: null, needsAttention: false, mails: [...a.mails, { kind, at }].slice(-20) });

/** An e-mail for this step went out. */
export function mailSent(a: Account, step: Extract<AccountStep, { do: "NOTIFY" | "WARN" }>, at: string): Account {
  if (step.do === "WARN") return { ...noted(a, a.state === "ACTIVE" ? "DEACTIVATION_WARNING" : "DELETION_WARNING", at), endsOn: step.on, warned: [...a.warned, step.daysBefore] };
  const notices = a.notices.filter((n) => n !== step.notice), next = { ...noted(a, step.notice, at), notices, mailWaiting: notices.length > 0 };
  return a.state === "DELETED" && !notices.length ? { ...next, email: null } : next;
}

export const addNotice = (a: Account, n: AccountNotice): Account => (a.notices.includes(n) ? a : { ...a, notices: [...a.notices, n], mailWaiting: true });

export const deactivated = (a: Account, at: string): Account => addNotice({ ...a, state: "DEACTIVATED", deactivatedAt: at, endsOn: null, warned: [], problem: null, needsAttention: false }, "DEACTIVATED");

/** Only the address stays, for the one last message; it goes when that was sent. */
export function deletedAccount(a: Account, at: string): Account {
  const gone: Account = { ...a, name: `Deleted ${audienceOf(a)}`, state: "DELETED", deletedAt: at, endsOn: null, warned: [], notices: [], mailWaiting: false, sendingSince: null, problem: null, needsAttention: false };
  return a.email ? addNotice(gone, "DELETED") : gone;
}

/** Something is open, or an e-mail cannot be sent. Warnings already sent no longer count: their date is not kept. */
export const heldAccount = (a: Account, problem: string): Account => ({ ...a, sendingSince: null, endsOn: null, warned: [], problem, needsAttention: true });

/* ---------------- The locked archive ---------------- */

export type ArchivedContact = { name: string; email: string | null; phone: string | null };
export type ArchivedPayment = { jobId: string; kind: "PAYMENT" | "REFUND"; amountInr: number; recordedAt: string };
export type ArchivedBusiness = { vendorId: string; name: string; gstin: string | null; cities: string[] };
/** The parts are erased at different times. `status` says whether anything is left. */
export type ArchivedPerson = {
  id: string;
  requestId: string;
  createdAt: string;
  status: "LOCKED" | "ERASED";
  details: { name: string; emails: string[]; phones: string[]; bookings: ({ jobId: string; accessContact: string } & ArchivedContact)[]; properties: { id: string; address: string }[]; /** A vendor's business. */ business?: ArchivedBusiness } | null;
  detailsUntil: string;
  billing: { contacts: ArchivedContact[]; payments: ArchivedPayment[] } | null;
  billingUntil: string | null;
  /** Who opened it, when and why. */
  views: { at: string; byId: string; by: string; reason: string }[];
};

/** The end of the last of `years` whole financial years after the one `iso` falls in (31 March, India time). */
export function billingUntil(iso: string, years: number): string {
  const india = new Date(Date.parse(iso) + 5.5 * 3_600_000);
  const endsIn = india.getUTCFullYear() + (india.getUTCMonth() >= 3 ? 1 : 0);
  return new Date(`${endsIn + years}-04-01T00:00:00+05:30`).toISOString();
}

/** What the parts of the platform know of a person, before it is erased. */
export type ArchiveInput = {
  requestId: string;
  name: string;
  email: string | null;
  phone?: string | null;
  business?: ArchivedBusiness;
  bookings: { jobId: string; name: string; email: string | null; phone: string | null; accessContact: string }[];
  properties: { id: string; address: string }[];
  payments: ArchivedPayment[];
};

export function archivePerson(p: ArchiveInput, rules: AccountRules, at: string): ArchivedPerson {
  const distinct = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))];
  const paid = new Set(p.payments.map((x) => x.jobId));
  const contacts = p.bookings.filter((b) => paid.has(b.jobId)).map(({ name, email, phone }) => ({ name, email, phone }));
  const latest = p.payments.map((x) => x.recordedAt).sort().at(-1);
  return {
    id: `ARC-${p.requestId}`, requestId: p.requestId, createdAt: at, status: "LOCKED",
    details: { name: p.name, emails: distinct([p.email, ...p.bookings.map((b) => b.email)]), phones: distinct([p.phone ?? null, ...p.bookings.map((b) => b.phone)]), bookings: p.bookings, properties: p.properties, ...(p.business ? { business: p.business } : {}) },
    detailsUntil: plus(at, rules.archiveDays),
    billing: latest ? { contacts: contacts.filter((c, i) => contacts.findIndex((x) => x.name === c.name && x.email === c.email && x.phone === c.phone) === i), payments: p.payments } : null,
    billingUntil: latest ? billingUntil(latest, rules.billingYears) : null,
    views: [],
  };
}

/** Takes away what is due, or returns null when nothing is. */
export function eraseDue(a: ArchivedPerson, now: string): ArchivedPerson | null {
  const details = a.details && a.detailsUntil > now ? a.details : null, billing = a.billing && a.billingUntil && a.billingUntil > now ? a.billing : null;
  if (details === a.details && billing === a.billing) return null;
  return { ...a, details, billing, status: details || billing ? "LOCKED" : "ERASED" };
}
