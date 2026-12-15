/**
 * AI evaluation and release gates (SSOT 25).
 *
 * Every AI feature has a golden dataset (repository folder `evals/<feature>/cases`), metrics and thresholds.
 * Running the evaluation against a real model writes a result into `ai-release.json`. The API serves a feature
 * only while that file holds a passing result for the feature's current prompt version, and CI fails when the
 * recorded result was made with a different dataset. Changing a prompt or the dataset therefore switches the
 * feature off until it is evaluated again: a regression cannot be released by accident.
 */
import release from "./ai-release.json" with { type: "json" };

export { checkGates, mean, round, type Gate, type GateDirection, type GateResult } from "./ai-gates.ts";

export type ReleaseRecord = {
  promptVersion: string;
  /** SHA-256 of the dataset's case files (sorted by name, each prefixed by its name). */
  datasetHash: string;
  provider: string;
  model: string;
  evaluatedAt: string;
  cases: number;
  metrics: Record<string, number>;
  pass: boolean;
  failures: string[];
};

const records = release as Record<string, ReleaseRecord | undefined>;

/** The recorded evaluation for a feature, if any. */
export function releaseRecord(feature: string): ReleaseRecord | null {
  return records[feature] ?? null;
}

/** Released means: evaluated with this exact prompt version, and every gate passed. */
export function isReleased(feature: string, promptVersion: string): boolean {
  const record = records[feature];
  return Boolean(record && record.pass && record.promptVersion === promptVersion);
}
