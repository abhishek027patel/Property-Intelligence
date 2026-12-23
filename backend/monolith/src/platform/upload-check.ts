import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { fileKind } from "../domain/image-file.ts";
import { conflict, ProblemError } from "../http/problem.ts";
import type { ObjectStorage } from "./integrations.ts";
import type { MalwareScanner } from "./malware.ts";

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

/** Refuses a file the virus check finds something in. Without a scanner nothing is checked: startup says so. */
export async function scanFile(scanner: MalwareScanner, bytes: Uint8Array): Promise<void> {
  if (scanner.provider !== "clamav") return;
  const r = await scanner.scan(bytes);
  if (r.clean) return;
  log("upload refused by the virus check", { found: r.found });
  throw refused("The virus check found a problem in this file. Scan your device, then use a clean copy.");
}

/**
 * Accepts a file that arrived through a signed link: the size, checksum and real kind must match what was announced, and
 * the virus check must pass. The bytes that were checked are then stored under a new name, because the link still works
 * for some minutes and could replace the first file. A refused file is deleted. Returns where the
 * accepted file is; call done() once that is saved, so a save that fails can be tried again.
 */
export async function acceptUpload(deps: { storage: ObjectStorage; scanner: MalwareScanner }, f: { objectKey: string; contentType: string; sizeBytes: number; sha256: string }): Promise<{ objectKey: string; done: () => Promise<void> }> {
  const stream = await deps.storage.read(f.objectKey);
  if (!stream) throw conflict("The file has not been uploaded yet.");
  const parts: Buffer[] = [];
  let size = 0;
  for await (const p of stream) { size += (p as Buffer).length; if (size > f.sizeBytes) { stream.destroy(); break; } parts.push(p as Buffer); }
  const bytes = Buffer.concat(parts);
  if (size !== f.sizeBytes || createHash("sha256").update(bytes).digest("hex") !== f.sha256) throw new ProblemError(422, "integrity-check-failed", "Uploaded file does not match", "Upload it again.");
  try {
    if (fileKind(bytes) !== f.contentType) throw refused("The file is not what its name says. Use a PDF, JPG or PNG file.");
    await scanFile(deps.scanner, bytes);
  } catch (e) {
    if (e instanceof ProblemError && e.code === "file-refused") await deps.storage.delete(f.objectKey);
    throw e;
  }
  const objectKey = `${f.objectKey}.checked`;
  await deps.storage.put(objectKey, f.contentType, bytes);
  return { objectKey, done: () => deps.storage.delete(f.objectKey).catch(() => undefined) };
}
