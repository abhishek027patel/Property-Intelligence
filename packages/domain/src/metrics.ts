/** Dashboard numbers (SSOT 107, 140.4). One calculation for the staff app and the admin API. */
import type { JobStatus, OpsJob } from "./operations.ts";

export const OPEN_STATUSES: JobStatus[] = ["REQUESTED", "SCHEDULED", "IN_PROGRESS", "SUBMITTED", "QA_REVIEW", "APPROVED"];

export type DashboardMetrics = {
  byStatus: Record<JobStatus, number>;
  openJobs: number;
  readyToSchedule: string[];
  qaQueue: string[];
  toDeliver: string[];
  paymentsPending: string[];
  refundsPending: string[];
  paidWorkInProgressInr: number;
  /** Request → delivery, in hours, over delivered jobs that have both timestamps. */
  turnaroundHours: { average: number | null; jobs: number };
  inspectorLoad: { inspectorId: string; active: number }[];
};

function firstAudit(job: OpsJob, words: string): string | null {
  return job.audit.find((e) => e.action.toLowerCase().includes(words))?.at ?? null;
}

export function dashboardMetrics(jobs: OpsJob[], inspectorIds: string[]): DashboardMetrics {
  const byStatus = { REQUESTED: 0, SCHEDULED: 0, IN_PROGRESS: 0, SUBMITTED: 0, QA_REVIEW: 0, APPROVED: 0, DELIVERED: 0, CANCELLED: 0 } as Record<JobStatus, number>;
  for (const j of jobs) byStatus[j.status] += 1;
  const open = jobs.filter((j) => OPEN_STATUSES.includes(j.status));
  const turnaround = jobs
    .filter((j) => j.status === "DELIVERED")
    .map((j) => {
      const end = firstAudit(j, "deliver");
      return end ? (Date.parse(end) - Date.parse(j.requestedAt)) / 3_600_000 : null;
    })
    .filter((h): h is number => h !== null && Number.isFinite(h));
  const ids = (pred: (j: OpsJob) => boolean) => jobs.filter(pred).map((j) => j.id);
  return {
    byStatus,
    openJobs: open.length,
    readyToSchedule: ids((j) => j.status === "REQUESTED" && j.payment === "PAID"),
    qaQueue: ids((j) => j.status === "SUBMITTED" || j.status === "QA_REVIEW"),
    toDeliver: ids((j) => j.status === "APPROVED"),
    paymentsPending: ids((j) => j.payment === "PENDING" && j.status !== "CANCELLED"),
    refundsPending: ids((j) => j.payment === "REFUND_PENDING"),
    paidWorkInProgressInr: open.filter((j) => j.payment === "PAID").reduce((n, j) => n + j.priceInr, 0),
    turnaroundHours: { average: turnaround.length ? Math.round(turnaround.reduce((a, b) => a + b, 0) / turnaround.length) : null, jobs: turnaround.length },
    inspectorLoad: inspectorIds.map((id) => ({
      inspectorId: id,
      active: open.filter((j) => j.inspectorId === id && (j.status === "SCHEDULED" || j.status === "IN_PROGRESS")).length,
    })),
  };
}
