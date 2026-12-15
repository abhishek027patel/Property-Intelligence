import { createHash, createHmac } from "node:crypto";
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { ProblemError } from "../http/problem.ts";
import type { ObjectStorage, StoredObject, UploadSlot } from "./integrations.ts";

/**
 * Cloud object storage through the S3 API — AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces, Backblaze B2,
 * Google Cloud Storage (S3 interoperability). Pre-signed URLs (AWS Signature V4) made with node:crypto; no SDK.
 * Clients upload straight to the bucket; the API never holds the file. The bucket needs a CORS rule allowing
 * PUT from the staff app's origin (see backend/monolith/README.md).
 */

export type S3Options = {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** e.g. https://<account>.r2.cloudflarestorage.com or http://minio:9000. Default: AWS for the region. */
  endpoint?: string | null;
  /** Path-style URLs (endpoint/bucket/key) — needed for MinIO and most self-hosted servers. */
  forcePathStyle?: boolean;
  fetch?: typeof fetch;
  now?: () => Date;
};

const SLOT_SECONDS = 15 * 60;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,300}$/;

/** RFC 3986 encoding as S3 expects. */
function enc(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
const sha256hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const hmac = (key: Buffer | string, s: string) => createHmac("sha256", key).update(s, "utf8").digest();

export class S3Storage implements ObjectStorage {
  readonly provider = "s3";
  private readonly o: Required<Omit<S3Options, "endpoint">> & { endpoint: URL };

  constructor(options: S3Options) {
    const endpoint = new URL(options.endpoint ?? `https://s3.${options.region}.amazonaws.com`);
    this.o = { ...options, endpoint, forcePathStyle: options.forcePathStyle ?? false, fetch: options.fetch ?? fetch, now: options.now ?? (() => new Date()) };
  }

  private target(objectKey: string): { host: string; path: string; origin: string } {
    if (!KEY_PATTERN.test(objectKey) || objectKey.split("/").some((p) => p === ".." || p === "." || p === "")) {
      throw new ProblemError(400, "invalid-object-key", "Invalid object key");
    }
    const keyPath = objectKey.split("/").map(enc).join("/");
    const { protocol, host } = this.o.endpoint;
    if (this.o.forcePathStyle) return { host, path: `/${enc(this.o.bucket)}/${keyPath}`, origin: `${protocol}//${host}` };
    const vhost = `${this.o.bucket}.${host}`;
    return { host: vhost, path: `/${keyPath}`, origin: `${protocol}//${vhost}` };
  }

  /** AWS Signature V4, query-string form (a pre-signed URL). Exposed for tests against AWS's published example. */
  presign(method: "GET" | "PUT" | "HEAD" | "DELETE", objectKey: string, expiresSeconds: number, headers: Record<string, string> = {}): string {
    const { host, path, origin } = this.target(objectKey);
    const now = this.o.now();
    const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const day = amzDate.slice(0, 8);
    const scope = `${day}/${this.o.region}/s3/aws4_request`;
    const signed: Record<string, string> = { host, ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim()])) };
    const names = Object.keys(signed).sort();
    const query: Record<string, string> = {
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${this.o.accessKeyId}/${scope}`,
      "X-Amz-Date": amzDate,
      "X-Amz-Expires": String(expiresSeconds),
      "X-Amz-SignedHeaders": names.join(";"),
    };
    const canonicalQuery = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k] ?? "")}`).join("&");
    const canonicalRequest = [method, path, canonicalQuery, names.map((n) => `${n}:${signed[n]}\n`).join(""), names.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256hex(canonicalRequest)].join("\n");
    const key = hmac(hmac(hmac(hmac(`AWS4${this.o.secretAccessKey}`, day), this.o.region), "s3"), "aws4_request");
    const signature = createHmac("sha256", key).update(stringToSign, "utf8").digest("hex");
    return `${origin}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }

  async createUploadSlot(objectKey: string, contentType: string, _sizeBytes: number): Promise<UploadSlot> {
    // Content-Type is signed, so the upload must use the declared type. Size and SHA-256 are checked on completion.
    const uploadUrl = this.presign("PUT", objectKey, SLOT_SECONDS, { "content-type": contentType });
    return { uploadUrl, expiresAt: new Date(this.o.now().getTime() + SLOT_SECONDS * 1000).toISOString(), objectKey };
  }

  private async get(objectKey: string): Promise<Response | null> {
    let res: Response;
    try {
      res = await this.o.fetch(this.presign("GET", objectKey, 60));
    } catch {
      throw new ProblemError(503, "storage-unreachable", "File storage did not respond");
    }
    if (res.status === 404) return null;
    if (!res.ok || !res.body) throw new ProblemError(502, "storage-error", "File storage error", `The storage service returned ${res.status}.`);
    return res;
  }

  /** Streams the object once to measure it and compute its SHA-256 (files are at most 25 MB). */
  async stat(objectKey: string): Promise<StoredObject | null> {
    const res = await this.get(objectKey);
    if (!res?.body) return null;
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of Readable.fromWeb(res.body as unknown as WebReadableStream<Uint8Array>)) {
      const buf = chunk as Buffer;
      size += buf.length;
      hash.update(buf);
    }
    return { sizeBytes: size, sha256: hash.digest("hex") };
  }

  async delete(objectKey: string): Promise<void> {
    let res: Response;
    try {
      res = await this.o.fetch(this.presign("DELETE", objectKey, 60), { method: "DELETE" });
    } catch {
      throw new ProblemError(503, "storage-unreachable", "File storage did not respond");
    }
    // S3 answers 204 whether or not the object existed; some compatible stores answer 404 for a missing object.
    if (!res.ok && res.status !== 404) throw new ProblemError(502, "storage-error", "File storage error", `The storage service returned ${res.status}.`);
  }

  async read(objectKey: string): Promise<Readable | null> {
    const res = await this.get(objectKey);
    return res?.body ? Readable.fromWeb(res.body as unknown as WebReadableStream<Uint8Array>) : null;
  }
}
