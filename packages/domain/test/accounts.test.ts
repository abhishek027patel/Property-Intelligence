import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCOUNT_RULES as RULES, accountRuleProblems, archivePerson, billingUntil, deactivated, deletedAccount, eraseDue, heldAccount, mailSent, newAccount, nextStep, seenAccount, type Account } from "../src/accounts.ts";
import { can } from "../src/access.ts";

const START = "2027-01-01T06:00:00.000Z";
const day = (n: number) => new Date(Date.parse(START) + n * 86_400_000).toISOString();
const account = () => newAccount({ id: "c-1", name: "Asha Rao", email: "asha@example.test", at: START });

/** One look a day, as the job does it; `mailWorks` says on which days e-mail can be sent. */
function live(a: Account, from: number, to: number, mailWorks: (d: number) => boolean = () => true) {
  const log: [number, string][] = [];
  for (let d = from; d <= to; d++) {
    for (let step = nextStep(a, RULES, day(d)); step; step = nextStep(a, RULES, day(d))) {
      if (step.do === "NOTIFY" || step.do === "WARN") {
        if (!mailWorks(d)) break;
        log.push([d, step.do === "WARN" ? `warn ${step.daysBefore}` : step.notice]);
        a = mailSent(a, step, day(d));
      } else {
        log.push([d, step.do]);
        a = step.do === "DEACTIVATE" ? deactivated(a, day(d)) : deletedAccount(a, day(d));
      }
    }
  }
  return { a, log };
}

test("90 days, then a year, each step after its warnings", () => {
  const { a, log } = live(account(), 0, 500);
  assert.deepEqual(log, [[60, "warn 30"], [83, "warn 7"], [90, "DEACTIVATE"], [90, "DEACTIVATED"], [425, "warn 30"], [448, "warn 7"], [453, "warn 2"], [455, "DELETE"], [455, "DELETED"]]);
  assert.deepEqual([a.name, a.email, a.state], ["Deleted customer", null, "DELETED"]);
});

test("nothing happens without its warning, and a late warning moves the date", () => {
  assert.deepEqual(live(account(), 0, 400, () => false).log, []);
  assert.deepEqual(live(account(), 0, 140, (d) => d >= 100).log, [[100, "warn 30"], [123, "warn 7"], [130, "DEACTIVATE"], [130, "DEACTIVATED"]]);
  assert.deepEqual(live(account(), 0, 120, (d) => d < 61 || d >= 95).log, [[60, "warn 30"], [95, "warn 7"], [102, "DEACTIVATE"], [102, "DEACTIVATED"]]);
});

test("signing in opens the account again; a deleted one starts anew", () => {
  const off = live(account(), 0, 430).a;
  const back = seenAccount(off, { name: "Asha Rao", email: null, at: day(431) })!;
  assert.deepEqual([back.state, back.warned, back.endsOn, back.email], ["ACTIVE", [], null, "asha@example.test"]);
  assert.equal(live(back, 431, 490).log.length, 0);
  assert.equal(seenAccount({ ...off, state: "DELETING" }, { name: "x", email: null, at: day(431) }), null);
  const gone = deletedAccount(off, day(455));
  assert.equal(seenAccount(gone, { name: "Asha", email: null, at: day(455) }), null, "a page still open");
  assert.equal(seenAccount(gone, { name: "Asha", email: null, at: day(460) })!.state, "ACTIVE");
});

test("after something was open, the warnings start again", () => {
  const warned = live(account(), 0, 85).a;
  const { log } = live(heldAccount(warned, "Job is open"), 200, 235);
  assert.deepEqual(log, [[200, "warn 30"], [223, "warn 7"], [230, "DEACTIVATE"], [230, "DEACTIVATED"]]);
});

test("billing records stay for eight whole financial years, India time", () => {
  assert.equal(billingUntil("2027-03-31T18:00:00Z", 8), "2035-03-31T18:30:00.000Z");
  assert.equal(billingUntil("2027-03-31T18:31:00Z", 8), "2036-03-31T18:30:00.000Z");
});

test("the archive erases each part in its time", () => {
  const booking = { jobId: "J1", name: "Asha Rao", email: "asha@example.test", phone: "+919800000000", accessContact: "Guard" };
  const input = { requestId: "DEL-1", name: "Asha Rao", email: "asha@example.test", bookings: [booking, { ...booking, jobId: "J2", phone: "+919811111111" }], properties: [{ id: "P1", address: "12 Lake Road" }], payments: [{ id: "PAY-1", jobId: "J1", kind: "PAYMENT" as const, amountInr: 8999, recordedAt: START }] };
  const locked = archivePerson(input, RULES, START);
  assert.deepEqual(locked.billing!.contacts, [{ name: "Asha Rao", email: "asha@example.test", phone: "+919800000000" }], "only the booking that was paid");
  assert.equal(eraseDue(locked, day(364)), null);
  const later = eraseDue(locked, day(366))!;
  assert.deepEqual([later.details, later.status, later.billing?.payments.length], [null, "LOCKED", 1]);
  assert.ok(!JSON.stringify(later).includes("Lake Road"));
  const end = eraseDue(later, "2035-04-01T00:00:00Z")!;
  assert.deepEqual([end.billing, end.status], [null, "ERASED"]);
  assert.equal(archivePerson({ ...input, payments: [] }, RULES, START).billing, null);
});

test("the periods have limits, and only security admins open the archive", () => {
  assert.deepEqual(accountRuleProblems(RULES), []);
  assert.equal(accountRuleProblems({ inactiveDays: 10, deleteAfterDays: 1, archiveDays: 30, billingYears: 1 }).length, 4);
  assert.ok(can(["security_admin"], "privacy.archive"));
  assert.ok(!can(["platform_admin"], "privacy.archive"));
});

test("staff: locked after the same time, never deleted, not opened by signing in with a page still open", () => {
  const { a, log } = live(newAccount({ id: "staff:s", audience: "staff", name: "Meera", email: "meera@example.test", at: START }), 0, 3000);
  assert.deepEqual(log, [[60, "warn 30"], [83, "warn 7"], [90, "DEACTIVATE"], [90, "DEACTIVATED"]]);
  assert.equal(seenAccount({ ...a, deactivatedAt: day(90) }, { name: "Meera", email: null, at: day(90) }), null);
});
