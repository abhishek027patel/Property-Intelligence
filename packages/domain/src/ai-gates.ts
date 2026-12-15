/**
 * Release gates (SSOT 25): pure helpers shared by every AI feature's rules. No file access, safe in the browser.
 */
export type GateDirection = "min" | "max";
export type Gate = { metric: string; direction: GateDirection; threshold: number; label: string };

export type GateResult = { pass: boolean; failures: string[] };

/** Checks aggregate metrics against the feature's gates. A missing metric fails its gate. */
export function checkGates(metrics: Record<string, number>, gates: Gate[]): GateResult {
  const failures: string[] = [];
  for (const gate of gates) {
    const value = metrics[gate.metric];
    if (value === undefined || Number.isNaN(value)) {
      failures.push(`${gate.label}: not measured`);
      continue;
    }
    const ok = gate.direction === "min" ? value >= gate.threshold : value <= gate.threshold;
    if (!ok) failures.push(`${gate.label}: ${round(value)} (needs ${gate.direction === "min" ? "≥" : "≤"} ${gate.threshold})`);
  }
  return { pass: failures.length === 0, failures };
}

/** Mean of per-case values, ignoring cases where the metric does not apply (null). */
export function mean(values: (number | null)[]): number {
  const usable = values.filter((v): v is number => v !== null);
  return usable.length === 0 ? Number.NaN : usable.reduce((sum, v) => sum + v, 0) / usable.length;
}

export function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
