import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { mediaKind, sameFamily, type MediaKind } from "../domain/image-file.ts";
import { conflict, ProblemError } from "../http/problem.ts";
import type { ObjectStorage } from "./integrations.ts";
import { scanUnavailable, type MalwareScanner, type ScanResult } from "./malware.ts";

export const refused = (detail: string) => new ProblemError(422, "file-refused", "This file cannot be accepted", detail);
const log = (msg: string, more: object) => { if (process.env.NODE_ENV !== "test") console.warn(JSON.stringify({ level: "warn", msg, ...more })); };

/**
 * The bytes of a small file sent as the body of a request, read from the connection itself: its type and announced size
 * are checked before anything is read, and reading stops at the limit whatever was announced.
 */
export async function readFileBody(req: IncomingMessage, o: { types: readonly string[]; maxBytes: number; wanted: string }): Promise<Uint8Array> {
  const tooLarge = () => new ProblemError(413, "too-large", "This is too large to send");
  if (!o.types.includes((req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase())) throw refused(o.wanted);
  if (req.headers["content-encoding"]) throw new ProblemError(415, "invalid-body", "Send the file without compression");
  if (Number(req.headers["content-length"] ?? 0) > o.maxBytes) throw tooLarge();
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) { size += (part as Buffer).length; if (size > o.maxBytes) throw tooLarge(); parts.push(part as Buffer); }
  if (!size) throw refused(o.wanted);
  return new Uint8Array(Buffer.concat(parts));
}

const REFUSED = "The virus check found a problem in this file. Scan your device, then use a clean copy.";
function verdict(r: ScanResult): ProblemError | null {
  if (r.clean) return null;
  log("upload refused by the virus check", { found: r.found });
  // ClamAV's own limits (AlertExceedsMax): it could not look at everything, so nobody can say that the file is clean.
  return refused(r.found.startsWith("Heuristics.Limits.Exceeded") ? "This file is too large or too deeply packed to check for viruses. Use a simpler copy." : REFUSED);
}
/** Refuses a file the virus check finds something in. Without a scanner nothing is checked: startup says so. */
export async function scanFile(scanner: MalwareScanner, bytes: Uint8Array): Promise<void> {
  if (scanner.provider !== "clamav") return;
  const no = verdict(await scanner.scan(bytes));
  if (no) throw no;
}

type Announced = { objectKey: string; contentType: string; sizeBytes: number; sha256: string;
  /** Phones mix up JPEG and HEIC, MP4 and MOV: accept the real one, and return it. */
  phoneMedia?: boolean };
type Deps = { storage: ObjectStorage; scanner: MalwareScanner };
/**
 * Reads a stored file once, piece by piece: its size, checksum and real kind must match what was announced, and the
 * virus check must pass. A refused file is deleted; one that could not be checked stays, so it can be tried again.
 * Returns the real kind.
 */
export async function checkStored(deps: Deps, f: Announced): Promise<MediaKind> {
  const stream = await deps.storage.read(f.objectKey);
  if (!stream) throw conflict("The file has not been uploaded yet.");
  const hash = createHash("sha256");
  let size = 0, head = Buffer.alloc(0), whole = false;
  async function* pieces() {
    for await (const part of stream!) {
      const b = part as Buffer;
      size += b.length;
      if (size > f.sizeBytes) break;
      hash.update(b);
      if (head.length < 1024) head = Buffer.concat([head, b.subarray(0, 1024)]);
      yield b;
    }
    whole = true;
  }
  // The scanner may answer before it has read everything (it found something, or it failed): the rest does not matter then.
  try {
    if (deps.scanner.provider === "clamav") {
      const no = verdict(await deps.scanner.scan(pieces()));
      if (no) throw no;
      if (!whole) throw scanUnavailable();
    } else for await (const _ of pieces()) void _;
    if (size !== f.sizeBytes || hash.digest("hex") !== f.sha256) throw new ProblemError(422, "integrity-check-failed", "Uploaded file does not match", "Size or SHA-256 differs from what was declared. Upload it again.");
    const kind = mediaKind(head);
    if (!kind || !(f.phoneMedia ? sameFamily(kind, f.contentType) : kind === f.contentType)) throw refused(f.phoneMedia ? "The file is not a photo, video or PDF as its name says." : "The file is not what its name says. Use a PDF, JPG or PNG file.");
    return kind;
  } catch (e) {
    if (e instanceof ProblemError && e.code === "file-refused") await deps.storage.delete(f.objectKey);
    throw e;
  } finally {
    stream.destroy();
  }
}

/**
 * Accepts a file that arrived through one signed link. The bytes that were checked are stored under a new name, because
 * the link still works for some minutes and could replace the first file. Files sent in parts do not need this: once
 * joined, their links are dead. Returns where the accepted file is and its real kind; call done() once that is saved, so
 * a save that fails can be tried again.
 */
export async function acceptUpload(deps: Deps, f: Announced): Promise<{ objectKey: string; kind: MediaKind; done: () => Promise<void> }> {
  const kind = await checkStored(deps, f), stream = await deps.storage.read(f.objectKey), parts: Buffer[] = [];
  let size = 0;
  if (stream) for await (const p of stream) { size += (p as Buffer).length; if (size > f.sizeBytes) break; parts.push(p as Buffer); }
  const bytes = Buffer.concat(parts);
  // Replaced between the two readings.
  if (createHash("sha256").update(bytes).digest("hex") !== f.sha256) throw new ProblemError(422, "integrity-check-failed", "Uploaded file does not match", "Upload it again.");
  const objectKey = `${f.objectKey}.checked`;
  await deps.storage.put(objectKey, kind, bytes);
  return { objectKey, kind, done: () => deps.storage.delete(f.objectKey).catch(() => undefined) };
}
