import { test } from "node:test";
import assert from "node:assert/strict";
import { appUpdate, compareVersions, deviceProblems, deviceView, missingParts, partCount, partSize, UPLOAD_PART_BYTES, type Device } from "../src/mobile.ts";

test("versions compare by number, not as text", () => {
  assert.ok(compareVersions("1.10.0", "1.9.9") > 0);
  assert.equal(compareVersions("2.0.0", "2.0.0"), 0);
  assert.ok(compareVersions("0.9.0", "1.0.0") < 0);
  assert.throws(() => compareVersions("1.0", "1.0.0"));
});

test("an app below the minimum must update; below the latest it may", () => {
  const policy = { minimumVersion: "1.2.0", latestVersion: "1.4.0" };
  assert.equal(appUpdate("1.1.9", policy), "REQUIRED");
  assert.equal(appUpdate("1.3.0", policy), "AVAILABLE");
  assert.equal(appUpdate("1.4.0", policy), "NONE");
});

test("device check-ins are checked, and each app belongs to one audience", () => {
  const ok = { installationId: "a1b2c3d4-0001", app: "inspector" as const, platform: "android" as const, appVersion: "1.0.0", name: "Pixel 8", pushToken: null };
  assert.deepEqual(deviceProblems(ok, "staff"), []);
  assert.match(deviceProblems(ok, "customer").join(" "), /not for this account/);
  assert.equal(deviceProblems({ ...ok, appVersion: "1.0", installationId: "x", name: " " }, "staff").length, 3);
});

test("the device view never shows the notification token or the owner id", () => {
  const d: Device = { id: "DEV-1", userId: "u1", installationId: "a1b2c3d4", app: "customer", platform: "ios", appVersion: "1.0.0", name: "iPhone", pushToken: "ExponentPushToken[abc123456]", status: "ACTIVE", createdAt: "2026-12-18T00:00:00Z", lastSeenAt: "2026-12-18T00:00:00Z", removedAt: null, removedBy: null };
  const v = deviceView(d);
  assert.equal(v.notifications, true);
  assert.equal(JSON.stringify(v).includes("abc123456"), false);
  assert.equal("userId" in v, false);
});

test("files split into 5 MiB parts; the last part holds the rest", () => {
  const size = UPLOAD_PART_BYTES * 2 + 100;
  assert.equal(partCount(size), 3);
  assert.equal(partSize(size, 1), UPLOAD_PART_BYTES);
  assert.equal(partSize(size, 3), 100);
  assert.equal(partSize(size, 4), null);
  assert.equal(partSize(size, 0), null);
  assert.equal(partCount(10), 1);
  assert.equal(partSize(10, 1), 10);
});

test("resuming asks only for parts that are missing or the wrong size", () => {
  const size = UPLOAD_PART_BYTES * 2 + 100;
  assert.deepEqual(missingParts(size, []), [1, 2, 3]);
  assert.deepEqual(missingParts(size, [{ partNumber: 1, sizeBytes: UPLOAD_PART_BYTES }, { partNumber: 3, sizeBytes: 50 }]), [2, 3]);
});
