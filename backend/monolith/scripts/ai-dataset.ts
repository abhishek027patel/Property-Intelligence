import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Repository folder of the golden datasets (SSOT 25). */
export const EVALS_DIR = join(import.meta.dirname, "../../../evals");

export function caseFiles(feature: string): string[] {
  const dir = join(EVALS_DIR, feature, "cases");
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => join(dir, f));
}

/** SHA-256 over the case files, each prefixed by its name, in name order. Any edit to the dataset changes it. */
export function datasetHash(feature: string): string {
  const hash = createHash("sha256");
  for (const file of caseFiles(feature)) {
    hash.update(file.slice(file.lastIndexOf("/") + 1));
    hash.update("\0");
    hash.update(readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function loadCases<T>(feature: string): T[] {
  return caseFiles(feature).map((file) => JSON.parse(readFileSync(file, "utf8")) as T);
}
