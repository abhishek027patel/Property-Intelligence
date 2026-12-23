import { createHash } from "node:crypto";
import { fileKind } from "../domain/image-file.ts";
import { conflict, ProblemError } from "../http/problem.ts";
import type { ObjectStorage } from "./integrations.ts";
import type { MalwareScanner } from "./malware.ts";

export const refused = (detail: string) => new ProblemError(422, "file-refused", "This file cannot be accepted", detail);
const log = (msg: string, more: object) => { if (process.env.NODE_ENV !== "test") console.warn(JSON.stringify({ level: "warn", msg, ...more })); };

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
