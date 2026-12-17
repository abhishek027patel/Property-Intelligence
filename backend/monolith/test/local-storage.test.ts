import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { LocalDiskStorage } from "../src/platform/local-storage.ts";

test("local storage keeps files inside its folder and checks size", async () => {
  const storage = new LocalDiskStorage({ root: mkdtempSync(join(tmpdir(), "pi-ls-")), publicBaseUrl: "http://api.test", signingKey: "k" });
  assert.throws(() => storage.pathFor("../etc/passwd"), /Invalid object key/);
  assert.throws(() => storage.pathFor("jobs/../../x"), /Invalid object key/);
  assert.throws(() => storage.pathFor("/abs"), /Invalid object key/);
  const n = await storage.write("jobs/J/evidence/E1", Readable.from([Buffer.from("hello")]), 10);
  assert.equal(n, 5);
  assert.deepEqual(await storage.stat("jobs/J/evidence/E1"), { sizeBytes: 5, sha256: createHash("sha256").update("hello").digest("hex") });
  await assert.rejects(storage.write("jobs/J/evidence/E2", Readable.from([Buffer.alloc(20)]), 10), /larger/);
  assert.equal(await storage.stat("jobs/J/evidence/E2"), null, "partial file removed");
  const slot = await storage.createUploadSlot("jobs/J/evidence/E3", "image/jpeg", 100);
  const u = new URL(slot.uploadUrl);
  assert.equal(u.origin, "http://api.test");
  const sig = u.searchParams.get("sig") ?? "";
  assert.ok(storage.verify(["PUT", "jobs/J/evidence/E3", "image/jpeg", "100", u.searchParams.get("expires") ?? ""], sig));
  assert.ok(!storage.verify(["PUT", "jobs/J/evidence/E3", "image/jpeg", "1000", u.searchParams.get("expires") ?? ""], sig), "size is signed");
});

test("local storage deletes objects; deleting a missing one is not an error", async () => {
  const storage = new LocalDiskStorage({ root: mkdtempSync(join(tmpdir(), "pi-ls-")), publicBaseUrl: "http://api.test", signingKey: "k" });
  await storage.write("properties/P/documents/D1", Readable.from([Buffer.from("deed")]), 10);
  await storage.delete("properties/P/documents/D1");
  assert.equal(await storage.stat("properties/P/documents/D1"), null);
  await storage.delete("properties/P/documents/D1");
  await assert.rejects(storage.delete("../outside"), /Invalid object key/);
});

test("resumable uploads: parts are kept per upload, can be sent again, and join in order", async () => {
  const storage = new LocalDiskStorage({ root: mkdtempSync(join(tmpdir(), "pi-ls-")), publicBaseUrl: "http://api.test", signingKey: "k" });
  const key = "jobs/J/evidence/E9";
  const { uploadId } = await storage.startMultipart(key, "video/mp4");
  const slot = await storage.createPartSlot(key, uploadId, 2, 3);
  const u = new URL(slot.uploadUrl);
  assert.equal(u.pathname.startsWith("/v1/storage/parts/"), true);
  assert.ok(storage.verify(["PART", key, uploadId, "2", "3", u.searchParams.get("expires") ?? ""], u.searchParams.get("sig") ?? ""));
  await storage.writePart(key, uploadId, 2, Readable.from([Buffer.from("xyz")]), 3);
  await storage.writePart(key, uploadId, 1, Readable.from([Buffer.from("bad")]), 5);
  await storage.writePart(key, uploadId, 1, Readable.from([Buffer.from("abcde")]), 5); // a retry replaces the part
  await assert.rejects(storage.writePart(key, uploadId, 3, Readable.from([Buffer.alloc(9)]), 5), /larger/);
  const parts = await storage.listParts(key, uploadId);
  assert.deepEqual(parts.map((p) => [p.partNumber, p.sizeBytes]), [[1, 5], [2, 3]]);
  await assert.rejects(storage.listParts("jobs/J/evidence/OTHER", uploadId), { code: "upload-gone" }, "an upload belongs to one key");
  await storage.completeMultipart(key, uploadId, parts);
  assert.deepEqual(await storage.stat(key), { sizeBytes: 8, sha256: createHash("sha256").update("abcdexyz").digest("hex") });
  await assert.rejects(storage.listParts(key, uploadId), { code: "upload-gone" }, "parts are removed once joined");
  await assert.rejects(storage.createPartSlot(key, "../../etc", 1, 1), /Invalid upload id/);
});
