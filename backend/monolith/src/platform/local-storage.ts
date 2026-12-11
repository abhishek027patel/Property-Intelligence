import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform, type Readable } from "node:stream";
import { ProblemError } from "../http/problem.ts";
import type { ObjectStorage, StoredObject, UploadSlot } from "./integrations.ts";

/**
 * Local-disk object storage (product owner, 6 Dec 2026: storage is local for now).
 * Works like S3 pre-signed URLs, so a cloud adapter can replace it without changing clients:
 * the API hands out a short-lived signed URL, the client PUTs the file straight to it, then tells the API
 * to complete the upload, which checks size and SHA-256.
 *
 * Single server only: files live in OBJECT_STORAGE_LOCAL_DIR. Back that folder up. Not for multiple instances.
 */

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,300}$/;
const SLOT_SECONDS = 15 * 60;

function b64url(s: string): string {
  return Buffer.from(s, "utf8").toString("base64url");
}

export class LocalDiskStorage implements ObjectStorage {
  readonly provider = "local";
  private readonly root: string;
  private readonly publicBaseUrl: string;
  private readonly key: Buffer;

  constructor(options: { root: string; publicBaseUrl: string; signingKey: string | null }) {
    this.root = path.resolve(options.root);
    this.publicBaseUrl = options.publicBaseUrl.replace(/\/$/, "");
    this.key = options.signingKey ? Buffer.from(options.signingKey, "utf8") : randomBytes(32);
  }

  /** Absolute path for a key, refusing anything that would escape the storage folder. */
  pathFor(objectKey: string): string {
    if (!KEY_PATTERN.test(objectKey) || objectKey.split("/").some((part) => part === ".." || part === "." || part === "")) {
      throw new ProblemError(400, "invalid-object-key", "Invalid object key");
    }
    const full = path.resolve(this.root, objectKey);
    if (!full.startsWith(this.root + path.sep)) throw new ProblemError(400, "invalid-object-key", "Invalid object key");
    return full;
  }

  sign(parts: string[]): string {
    return createHmac("sha256", this.key).update(parts.join("\n")).digest("base64url");
  }

  verify(parts: string[], signature: string): boolean {
    const expected = Buffer.from(this.sign(parts));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  async createUploadSlot(objectKey: string, contentType: string, sizeBytes: number): Promise<UploadSlot> {
    this.pathFor(objectKey);
    const expires = Math.floor(Date.now() / 1000) + SLOT_SECONDS;
    const sig = this.sign(["PUT", objectKey, contentType, String(sizeBytes), String(expires)]);
    const qs = new URLSearchParams({ ct: contentType, size: String(sizeBytes), expires: String(expires), sig });
    return { uploadUrl: `${this.publicBaseUrl}/v1/storage/objects/${b64url(objectKey)}?${qs.toString()}`, expiresAt: new Date(expires * 1000).toISOString(), objectKey };
  }

  async stat(objectKey: string): Promise<StoredObject | null> {
    const file = this.pathFor(objectKey);
    try {
      const s = await stat(file);
      const hash = createHash("sha256");
      await pipeline(createReadStream(file), hash);
      return { sizeBytes: s.size, sha256: hash.digest("hex") };
    } catch {
      return null;
    }
  }

  async delete(objectKey: string): Promise<void> {
    await rm(this.pathFor(objectKey), { force: true });
  }

  async read(objectKey: string): Promise<Readable | null> {
    const file = this.pathFor(objectKey);
    try {
      await stat(file);
      return createReadStream(file);
    } catch {
      return null;
    }
  }

  /** Writes the body to a temporary file, enforcing the size limit, then moves it into place. */
  async write(objectKey: string, body: Readable, maxBytes: number): Promise<number> {
    const file = this.pathFor(objectKey);
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${randomBytes(6).toString("hex")}.part`;
    let total = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _enc, done) {
        total += chunk.length;
        if (total > maxBytes) done(new ProblemError(413, "too-large", "File is larger than the upload slot allows"));
        else done(null, chunk);
      },
    });
    try {
      await pipeline(body, limit, createWriteStream(temp, { flags: "wx" }));
      await rename(temp, file);
      return total;
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }
}
