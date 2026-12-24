import type { StoredDocument } from "../domain/documents.ts";
import { ProblemError } from "../http/problem.ts";
import type { EvidenceRecord } from "../modules/evidence/evidence-module.ts";
import type { PartnerFile } from "../modules/vendors/vendors-module.ts";
import type { ObjectStorage } from "./integrations.ts";
import { findEvery, type AggregateStore } from "./store.ts";

/** Decided 25 Dec 2026. A finished upload is never touched, whatever its age. */
export const UNFINISHED_DAYS = 7;
const EVERY_MS = 6 * 60 * 60 * 1000;

type Deps = { storage: ObjectStorage; evidence: AggregateStore<EvidenceRecord>; documents: AggregateStore<StoredDocument>; partnerFiles: AggregateStore<PartnerFile> };

/**
 * Deletes what arrived of uploads that were started and never finished: abandoned, or with a wrong checksum. The record
 * stays and says when it was cleared. An inspector's phone keeps its own copy until the server has the file, so it
 * starts such a file again.
 */
export async function clearUnfinishedUploads(deps: Deps, now = Date.now()): Promise<number> {
  if (deps.storage.provider === "none") return 0;
  const before = new Date(now - UNFINISHED_DAYS * 86_400_000).toISOString();
  const clearedAt = new Date(now).toISOString();
  let cleared = 0;
  /** The record is marked first: if someone finishes the upload at this moment, one of the two saves is refused. */
  async function clear<T extends { clearedAt?: string }>(store: AggregateStore<T>, row: { id: string; data: T; version: number }, remove: () => Promise<void>): Promise<void> {
    let marked;
    try {
      marked = await store.save(row.id, { ...row.data, clearedAt }, row.version);
    } catch (e) {
      if (e instanceof ProblemError && e.status === 409) return; // it was finished, or another copy of the API cleared it
      throw e;
    }
    try {
      await remove();
      cleared++;
    } catch (error) {
      console.error(JSON.stringify({ level: "error", msg: "unfinished upload not deleted; will retry", id: row.id, error: String(error) }));
      await store.save(row.id, row.data, marked.version);
    }
  }
  for (const e of await findEvery(deps.evidence, { status: "UPLOAD_PENDING", clearedAt: null })) {
    if (e.data.createdAt >= before) continue;
    await clear(deps.evidence, e, async () => {
      const { uploadId, joined, objectKey, thumbnail } = e.data;
      if (uploadId && !joined) await deps.storage.abortMultipart(objectKey, uploadId).catch((error: unknown) => { if (!(error instanceof ProblemError && error.code === "upload-gone")) throw error; });
      await deps.storage.delete(objectKey);
      if (thumbnail) await deps.storage.delete(thumbnail.objectKey);
    });
  }
  // An erased document has no file any more (objectKey "").
  for (const d of await findEvery(deps.documents, { stored: false, clearedAt: null })) if (d.data.uploadedAt < before && d.data.objectKey) await clear(deps.documents, d, () => deps.storage.delete(d.data.objectKey));
  for (const f of await findEvery(deps.partnerFiles, { stored: false, clearedAt: null })) if (f.data.uploadedAt < before && f.data.objectKey) await clear(deps.partnerFiles, f, () => deps.storage.delete(f.data.objectKey));
  return cleared;
}

/** Every six hours, starting a few minutes after the start. Several copies may run it: each file is cleared once. */
export function startUploadCleanup(deps: Deps): () => void {
  const run = () => void clearUnfinishedUploads(deps).then(
    (n) => { if (n) console.log(JSON.stringify({ level: "info", msg: "unfinished uploads deleted", count: n })); },
    (error: unknown) => console.error(JSON.stringify({ level: "error", msg: "upload clean-up failed; will retry", error: String(error) })),
  );
  const first = setTimeout(run, 5 * 60 * 1000).unref();
  const timer = setInterval(run, EVERY_MS).unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}
