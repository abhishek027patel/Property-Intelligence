import { test } from "node:test";
import assert from "node:assert/strict";
import { can, isStaff, jobActionPermission, knownRoles, permissionsFor } from "../src/access.ts";

test("unknown identity-provider roles are dropped", () => {
  assert.deepEqual(knownRoles(["offline_access", "qa", "uma_authorization", "qa"]), ["qa"]);
});

test("permissions are the union of roles", () => {
  assert.ok(can(["qa"], "reports.approve"));
  assert.ok(!can(["operations"], "reports.approve"));
  assert.ok(can(["operations", "qa"], "reports.approve"));
  assert.deepEqual(permissionsFor(["security_admin"]), ["audit.export", "audit.view", "integrations.view", "privacy.archive", "privacy.manage"]);
});

test("customers have no staff permissions", () => {
  assert.deepEqual(permissionsFor(["customer"]), []);
  assert.equal(isStaff(["customer"]), false);
  assert.equal(isStaff(["inspector"]), true);
});

test("approval and refunds are separated", () => {
  assert.equal(jobActionPermission.APPROVE, "reports.approve");
  assert.equal(jobActionPermission.MARK_REFUNDED, "refunds.complete");
  assert.ok(!can(["qa"], jobActionPermission.MARK_REFUNDED));
});
