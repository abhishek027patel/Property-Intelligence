import { test } from "node:test";
import assert from "node:assert/strict";
import { enabledChangeProblem, inviteProblems, isEmail, roleChangeProblem, type StaffAccount } from "../src/staff.ts";

const account = (id: string, roles: StaffAccount["roles"], enabled = true): StaffAccount =>
  ({ id, email: `${id}@example.test`, firstName: id, lastName: "", roles, enabled, invitePending: false, createdAt: null });
const team = [account("admin1", ["platform_admin"]), account("ops1", ["operations"]), account("admin2", ["platform_admin"], false)];

test("an invite needs a valid new email, a name and a known role", () => {
  assert.deepEqual(inviteProblems({ email: "new@example.test", firstName: "Asha", lastName: "", roles: ["qa"] }, team), []);
  assert.deepEqual(inviteProblems({ email: "OPS1@example.test", firstName: " ", lastName: "", roles: ["root"] }, team), [
    "This email already has a staff account.", "Enter a first name (up to 60 characters).", "Choose at least one role.", "Unknown role.",
  ]);
  assert.deepEqual(inviteProblems({ email: "not-an-email", firstName: "A", lastName: "", roles: ["customer"] }, team), [
    "Enter a valid email address.", "Choose at least one role.", "Unknown role.",
  ]);
});

test("nobody can lock the platform out of its admin console", () => {
  assert.equal(roleChangeProblem(team, "admin1", "ops1", ["operations", "qa"]), null);
  assert.equal(roleChangeProblem(team, "admin1", "admin1", ["operations"]), "You cannot remove your own platform admin role. Ask another platform admin.");
  assert.equal(roleChangeProblem(team, "other", "admin1", ["operations"]), "Keep at least one active platform admin.");
  assert.equal(roleChangeProblem(team, "admin1", "ops1", []), "Keep at least one role, or disable the account instead.");
  assert.equal(enabledChangeProblem(team, "admin1", "admin1", false), "You cannot disable your own account.");
  assert.equal(enabledChangeProblem(team, "other", "admin1", false), "Keep at least one active platform admin.");
  assert.equal(enabledChangeProblem(team, "admin1", "admin2", true), null);
  const two = [...team.slice(0, 2), account("admin2", ["platform_admin"])];
  assert.equal(enabledChangeProblem(two, "admin2", "admin1", false), null);
  assert.equal(roleChangeProblem(two, "admin2", "admin1", ["qa"]), null);
});

test("email check: plausible addresses only, and fast on crafted input", () => {
  for (const ok of ["a@b.co", "asha.k+ops@example.co.in"]) assert.equal(isEmail(ok), true, ok);
  for (const bad of ["", "a@b", "@b.co", "a@@b.co", "a@b.co@c.in", "a@.co", "a@b.", "a b@c.in", `${"a".repeat(250)}@b.co`]) assert.equal(isEmail(bad), false, bad);
  // The input CodeQL flagged for the old regular expression: "!@!." then many "!.".
  const crafted = `!@!.${"!.".repeat(50_000)}`;
  const started = performance.now();
  isEmail(crafted);
  assert.ok(performance.now() - started < 50, "linear time");
});
