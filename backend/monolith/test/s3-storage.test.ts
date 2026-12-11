import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { S3Storage } from "../src/platform/s3-storage.ts";

const example = {
  bucket: "examplebucket",
  region: "us-east-1",
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  endpoint: "https://s3.amazonaws.com",
  now: () => new Date("2013-05-24T00:00:00Z"),
};

test("pre-signed GET matches AWS's published Signature V4 example", () => {
  // From the AWS S3 docs, "Authenticating Requests: Using Query Parameters" (GET /test.txt, 86400 s).
  const url = new URL(new S3Storage(example).presign("GET", "test.txt", 86400));
  assert.equal(url.host, "examplebucket.s3.amazonaws.com");
  assert.equal(url.searchParams.get("X-Amz-Signature"), "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
});

test("path style for MinIO and similar; content type is signed on upload links", async () => {
  const s3 = new S3Storage({ ...example, endpoint: "http://minio:9000", forcePathStyle: true });
  const slot = await s3.createUploadSlot("jobs/J/evidence/E1", "image/jpeg", 10);
  const url = new URL(slot.uploadUrl);
  assert.equal(url.origin, "http://minio:9000");
  assert.equal(url.pathname, "/examplebucket/jobs/J/evidence/E1");
  assert.equal(url.searchParams.get("X-Amz-SignedHeaders"), "content-type;host");
  assert.throws(() => s3.presign("GET", "../secret", 60), /Invalid object key/);
});

test("stat streams the object to compute size and SHA-256; 404 means missing", async () => {
  const body = Buffer.from("evidence bytes");
  const fake: typeof fetch = async (input) => (String(input).includes("missing") ? new Response(null, { status: 404 }) : new Response(body, { status: 200 }));
  const s3 = new S3Storage({ ...example, fetch: fake });
  assert.deepEqual(await s3.stat("jobs/J/evidence/E1"), { sizeBytes: body.length, sha256: createHash("sha256").update(body).digest("hex") });
  assert.equal(await s3.stat("jobs/J/evidence/missing"), null);
});

test("delete sends a signed DELETE; 404 from a compatible store counts as already gone", async () => {
  const seen: { url: string; method: string | undefined }[] = [];
  const fake: typeof fetch = async (input, init) => {
    seen.push({ url: String(input), method: init?.method });
    return new Response(null, { status: String(input).includes("missing") ? 404 : 204 });
  };
  const s3 = new S3Storage({ ...example, fetch: fake });
  await s3.delete("properties/P/documents/D1");
  await s3.delete("properties/P/documents/missing");
  assert.equal(seen[0]?.method, "DELETE");
  assert.ok(seen[0]?.url.includes("X-Amz-Signature="));
  const failing = new S3Storage({ ...example, fetch: async () => new Response(null, { status: 403 }) });
  await assert.rejects(failing.delete("x"), /returned 403/);
});
