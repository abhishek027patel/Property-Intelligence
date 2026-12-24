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
  assert.equal(url.searchParams.get("X-Amz-SignedHeaders"), "content-length;content-type;host");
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

test("resumable uploads use S3 multipart: start, signed part links, list, complete", async () => {
  const seen: { url: URL; method: string | undefined; body: string }[] = [];
  const fake: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    seen.push({ url, method: init?.method, body: typeof init?.body === "string" ? init.body : "" });
    if (url.searchParams.has("uploads")) return new Response("<InitiateMultipartUploadResult><UploadId>UP-1</UploadId></InitiateMultipartUploadResult>");
    if (init?.method === "GET") return new Response("<ListPartsResult><Part><PartNumber>2</PartNumber><ETag>&quot;b2&quot;</ETag><Size>3</Size></Part><Part><PartNumber>1</PartNumber><ETag>&quot;a1&quot;</ETag><Size>5</Size></Part></ListPartsResult>");
    if (init?.method === "POST") return new Response("<CompleteMultipartUploadResult></CompleteMultipartUploadResult>");
    return new Response(null, { status: 204 });
  };
  const s3 = new S3Storage({ ...example, fetch: fake });
  assert.deepEqual(await s3.startMultipart("jobs/J/evidence/E1", "video/mp4"), { uploadId: "UP-1" });
  assert.equal(seen[0]?.url.searchParams.get("X-Amz-SignedHeaders"), "content-type;host");
  const slot = new URL((await s3.createPartSlot("jobs/J/evidence/E1", "UP-1", 2, 3)).uploadUrl);
  assert.equal(slot.searchParams.get("partNumber"), "2");
  assert.equal(slot.searchParams.get("uploadId"), "UP-1");
  assert.ok(slot.searchParams.get("X-Amz-Signature"));
  const parts = await s3.listParts("jobs/J/evidence/E1", "UP-1");
  assert.deepEqual(parts, [{ partNumber: 1, sizeBytes: 5, etag: '"a1"' }, { partNumber: 2, sizeBytes: 3, etag: '"b2"' }]);
  await s3.completeMultipart("jobs/J/evidence/E1", "UP-1", parts);
  const complete = seen.at(-1);
  assert.equal(complete?.method, "POST");
  assert.match(complete?.body ?? "", /<Part><PartNumber>1<\/PartNumber><ETag>&quot;a1&quot;<\/ETag><\/Part><Part><PartNumber>2</);
  // An expired upload is a conflict the app can act on (start again), not a server error.
  const gone = new S3Storage({ ...example, fetch: async () => new Response("<Error><Code>NoSuchUpload</Code></Error>", { status: 404 }) });
  await assert.rejects(gone.listParts("jobs/J/evidence/E1", "UP-1"), { code: "upload-gone" });
  await gone.abortMultipart("jobs/J/evidence/E1", "UP-1");
});
