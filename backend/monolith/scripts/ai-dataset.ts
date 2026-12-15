import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/** Repository folder of the golden datasets (SSOT 25). */
export const EVALS_DIR = join(import.meta.dirname, "../../../evals");

export function caseFiles(feature: string): string[] {
  const dir = join(EVALS_DIR, feature, "cases");
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => join(dir, f));
}

/** Every file of a dataset (cases and any images), sorted by path within the feature folder. */
function datasetFiles(feature: string): string[] {
  const root = join(EVALS_DIR, feature);
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name === "README.md" ? [] : [join(dir, e.name)]));
  return walk(root).sort((a, b) => relative(root, a).localeCompare(relative(root, b)));
}

/** SHA-256 over the dataset files, each prefixed by its path. Any edit to a case or an image changes it. */
export function datasetHash(feature: string): string {
  const root = join(EVALS_DIR, feature);
  const hash = createHash("sha256");
  for (const file of datasetFiles(feature)) {
    hash.update(relative(root, file));
    hash.update("\0");
    hash.update(readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function loadCases<T>(feature: string): T[] {
  return caseFiles(feature).map((file) => JSON.parse(readFileSync(file, "utf8")) as T);
}

/** A dataset file (for example an image) as base64. */
export function datasetFileBase64(feature: string, path: string): string {
  return readFileSync(join(EVALS_DIR, feature, path)).toString("base64");
}
