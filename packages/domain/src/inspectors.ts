/** Inspector profiles and scheduling rules (SSOT 34, 140.4 Inspectors, 140.8). */
import type { OpsJob } from "./operations.ts";

export type Unavailability = { from: string; to: string; reason: string }; // ISO dates, inclusive (IST)

export type InspectorProfile = {
  id: string;
  name: string;
  cities: string[];
  qualifications: string[];
  active: boolean;
  /** Identity-provider subject of this inspector's account, once sign-in is connected. */
  userId: string | null;
  unavailable: Unavailability[];
  /** Most inspections a day this inspector should take. */
  dailyCapacity: number;
};

/** Calendar date in India (all scheduling is in IST). */
export function istDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** Reasons this inspector cannot take this job at this time. Empty list = can be scheduled. */
export function schedulingProblems(inspector: InspectorProfile, job: Pick<OpsJob, "id" | "city">, scheduledAt: string, allJobs: OpsJob[]): string[] {
  const problems: string[] = [];
  if (!inspector.active) problems.push(`${inspector.name} is not active.`);
  if (!inspector.cities.some((c) => c.toLowerCase() === job.city.toLowerCase())) problems.push(`${inspector.name} does not cover ${job.city}.`);
  const day = istDate(scheduledAt);
  const away = inspector.unavailable.find((u) => u.from <= day && day <= u.to);
  if (away) problems.push(`${inspector.name} is unavailable on ${day}${away.reason ? ` (${away.reason})` : ""}.`);
  const sameDay = allJobs.filter(
    (j) => j.id !== job.id && j.inspectorId === inspector.id && j.scheduledAt && istDate(j.scheduledAt) === day && (j.status === "SCHEDULED" || j.status === "IN_PROGRESS"),
  );
  if (sameDay.length >= inspector.dailyCapacity) problems.push(`${inspector.name} already has ${sameDay.length} inspection(s) on ${day} (capacity ${inspector.dailyCapacity}).`);
  return problems;
}

export type InspectorWorkload = {
  inspectorId: string;
  upcoming: number;
  inProgress: number;
  inQa: number;
  completed: number;
  findingsReviewed: number;
  findingsTotal: number;
  changesRequested: number;
  evidencePerFinding: number | null;
};

/** Workload and QA-derived quality signals, as counts (never a single rating). */
export function workload(inspectorId: string, jobs: OpsJob[]): InspectorWorkload {
  const mine = jobs.filter((j) => j.inspectorId === inspectorId);
  const reviews = mine.flatMap((j) => j.qa);
  const evidence = reviews.reduce((n, q) => n + q.evidenceCount, 0);
  return {
    inspectorId,
    upcoming: mine.filter((j) => j.status === "SCHEDULED").length,
    inProgress: mine.filter((j) => j.status === "IN_PROGRESS").length,
    inQa: mine.filter((j) => j.status === "SUBMITTED" || j.status === "QA_REVIEW").length,
    completed: mine.filter((j) => j.status === "APPROVED" || j.status === "DELIVERED").length,
    findingsReviewed: reviews.filter((q) => q.decision !== "PENDING").length,
    findingsTotal: reviews.length,
    changesRequested: reviews.filter((q) => q.decision === "CHANGES_REQUESTED").length,
    evidencePerFinding: reviews.length ? Math.round((evidence / reviews.length) * 10) / 10 : null,
  };
}
