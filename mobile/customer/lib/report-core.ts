import type { Finding, PropertyWorkspace } from "@pi/domain/property";
import type { Severity } from "@pi/domain/trust";

const ORDER: Record<Severity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

/** Most serious first; ties keep the report's own order. */
export const bySeverity = (findings: Finding[]) => [...findings].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);

/** "2 high, 1 medium": counts per severity, in order, only those present. */
export function severityCounts(findings: Finding[]): string {
  const counts = new Map<Severity, number>();
  for (const f of findings) counts.set(f.severity, (counts.get(f.severity) ?? 0) + 1);
  return (Object.keys(ORDER) as Severity[]).filter((s) => counts.has(s)).map((s) => `${counts.get(s)} ${s.toLowerCase()}`).join(", ");
}

/** A report exists for the customer once it was delivered; before that the workspace has no findings to show. */
export const hasReport = (w: PropertyWorkspace) => w.report.findings.length > 0 || w.report.systems.length > 0;
