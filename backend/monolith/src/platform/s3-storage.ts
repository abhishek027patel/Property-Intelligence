import { createHash, createHmac } from "node:crypto";
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { ProblemError } from "../http/problem.ts";
import type { ObjectStorage, StoredObject, StoredPart, UploadSlot } from "./integrations.ts";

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
/** How long storage may take to answer, and to send or take a whole file (at most 200 MB, or to join its parts). */
const ANSWER_MS = 15_000;
const TRANSFER_MS = 120_000;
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
  presign(method: "GET" | "PUT" | "HEAD" | "DELETE" | "POST", objectKey: string, expiresSeconds: number, headers: Record<string, string> = {}, params: Record<string, string> = {}): string {
    const { host, path, origin } = this.target(objectKey);
    const now = this.o.now();
    const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const day = amzDate.slice(0, 8);
    const scope = `${day}/${this.o.region}/s3/aws4_request`;
    const signed: Record<string, string> = { host, ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim()])) };
    const names = Object.keys(signed).sort();
    const query: Record<string, string> = {
      ...params,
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

  async createUploadSlot(objectKey: string, contentType: string, sizeBytes: number): Promise<UploadSlot> {
    // Type and size are signed: storage refuses anything else (clients send Content-Length by themselves). SHA-256 is checked on completion.
    const uploadUrl = this.presign("PUT", objectKey, SLOT_SECONDS, { "content-type": contentType, "content-length": String(sizeBytes) });
    return { uploadUrl, expiresAt: new Date(this.o.now().getTime() + SLOT_SECONDS * 1000).toISOString(), objectKey };
  }

  /** `whole`: the file must have arrived within this time too. Without it only the start is limited (a slow reader is fine). */
  private async get(objectKey: string, whole?: number): Promise<Response | null> {
    const start = new AbortController();
    const timer = setTimeout(() => start.abort(), ANSWER_MS);
    let res: Response;
    try {
      res = await this.o.fetch(this.presign("GET", objectKey, 60), { signal: whole ? AbortSignal.any([start.signal, AbortSignal.timeout(whole)]) : start.signal });
    } catch {
      throw new ProblemError(503, "storage-unreachable", "File storage did not respond");
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 404) return null;
    if (!res.ok || !res.body) throw new ProblemError(502, "storage-error", "File storage error", `The storage service returned ${res.status}.`);
    return res;
  }

  /** Streams the object once to measure it and compute its SHA-256 (files are at most 25 MB). */
  async stat(objectKey: string): Promise<StoredObject | null> {
    const res = await this.get(objectKey, TRANSFER_MS);
    if (!res?.body) return null;
    const hash = createHash("sha256");
    let size = 0;
    try {
      for await (const chunk of Readable.fromWeb(res.body as unknown as WebReadableStream<Uint8Array>)) {
        const buf = chunk as Buffer;
        size += buf.length;
        hash.update(buf);
      }
    } catch {
      throw new ProblemError(503, "storage-unreachable", "File storage did not respond");
    }
    return { sizeBytes: size, sha256: hash.digest("hex") };
  }

  async delete(objectKey: string): Promise<void> {
    let res: Response;
    try {
      res = await this.o.fetch(this.presign("DELETE", objectKey, 60), { method: "DELETE", signal: AbortSignal.timeout(ANSWER_MS) });
    } catch {
      throw new ProblemError(503, "storage-unreachable", "File storage did not respond");
    }
    // S3 answers 204 whether or not the object existed; some compatible stores answer 404 for a missing object.
    if (!res.ok && res.status !== 404) throw new ProblemError(502, "storage-error", "File storage error", `The storage service returned ${res.status}.`);
  }

  async put(objectKey: string, contentType: string, bytes: Uint8Array): Promise<void> {
    let res: Response;
    try {
      res = await this.o.fetch(this.presign("PUT", objectKey, 60, { "content-type": contentType }), { method: "PUT", headers: { "content-type": contentType }, body: Buffer.from(bytes), signal: AbortSignal.timeout(TRANSFER_MS) });
    } catch {
      throw new ProblemError(503, "storage-unreachable", "File storage did not respond");
    }
    if (!res.ok) throw new ProblemError(502, "storage-error", "File storage error", `The storage service returned ${res.status}.`);
  }

  async read(objectKey: string): Promise<Readable | null> {
    const res = await this.get(objectKey);
    return res?.body ? Readable.fromWeb(res.body as unknown as WebReadableStream<Uint8Array>) : null;
  }

  /** A signed request the API itself makes (multipart control calls), with errors as problems. */
  private async call(method: "GET" | "POST" | "DELETE", objectKey: string, params: Record<string, string>, body?: string): Promise<string> {
    let res: Response;
    try {
      res = await this.o.fetch(this.presign(method, objectKey, 60, {}, params), { method, signal: AbortSignal.timeout(TRANSFER_MS), ...(body === undefined ? {} : { body, headers: { "content-type": "application/xml" } }) });
    } catch {
      throw new ProblemError(503, "storage-unreachable", "File storage did not respond");
    }
    const text = await res.text();
    // CompleteMultipartUpload can answer 200 with an <Error> body.
    if (!res.ok || /<Error>/.test(text)) {
      if (res.status === 404 || /NoSuchUpload/.test(text)) throw new ProblemError(409, "upload-gone", "This upload has expired or was abandoned", "Start the upload again.");
      throw new ProblemError(502, "storage-error", "File storage error", `The storage service returned ${res.status}.`);
    }
    return text;
  }

  async startMultipart(objectKey: string, contentType: string): Promise<{ uploadId: string }> {
    let res: Response;
    try {
      res = await this.o.fetch(this.presign("POST", objectKey, 60, { "content-type": contentType }, { uploads: "" }), { method: "POST", signal: AbortSignal.timeout(ANSWER_MS), headers: { "content-type": contentType } });
    } catch {
      throw new ProblemError(503, "storage-unreachable", "File storage did not respond");
    }
    const text = await res.text();
    const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(text)?.[1];
    if (!res.ok || !uploadId) throw new ProblemError(502, "storage-error", "File storage error", `The storage service returned ${res.status}.`);
    return { uploadId };
  }

  async createPartSlot(objectKey: string, uploadId: string, partNumber: number, sizeBytes: number): Promise<UploadSlot> {
    const uploadUrl = this.presign("PUT", objectKey, SLOT_SECONDS, { "content-length": String(sizeBytes) }, { partNumber: String(partNumber), uploadId });
    return { uploadUrl, expiresAt: new Date(this.o.now().getTime() + SLOT_SECONDS * 1000).toISOString(), objectKey };
  }

  /** Parts already uploaded (at most 40 for a 200 MB file in 5 MiB parts, so one page). */
  async listParts(objectKey: string, uploadId: string): Promise<StoredPart[]> {
    const xml = await this.call("GET", objectKey, { uploadId, "max-parts": "1000" });
    const parts: StoredPart[] = [];
    for (const m of xml.matchAll(/<Part>([\s\S]*?)<\/Part>/g)) {
      const block = m[1] ?? "";
      const n = Number(/<PartNumber>(\d+)<\/PartNumber>/.exec(block)?.[1]);
      const size = Number(/<Size>(\d+)<\/Size>/.exec(block)?.[1]);
      const etag = (/<ETag>([^<]+)<\/ETag>/.exec(block)?.[1] ?? "").replace(/&(?:quot|#34|#x22);/gi, '"'); // AWS writes &quot;, servers written in Go &#34;
      if (n && etag) parts.push({ partNumber: n, sizeBytes: size, etag });
    }
    return parts.sort((a, b) => a.partNumber - b.partNumber);
  }

  async completeMultipart(objectKey: string, uploadId: string, parts: StoredPart[]): Promise<void> {
    const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    const body = `<CompleteMultipartUpload>${parts.map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${esc(p.etag)}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
    await this.call("POST", objectKey, { uploadId }, body);
  }

  async abortMultipart(objectKey: string, uploadId: string): Promise<void> {
    try {
      await this.call("DELETE", objectKey, { uploadId });
    } catch (error) {
      if (!(error instanceof ProblemError && error.status === 409)) throw error;
    }
  }
}
