"use client";

import Link from "next/link";
import type { JobStatus, OpsJob } from "@pi/domain/operations";
import { paymentLabel, statusLabel } from "@pi/domain/operations";
import { formatInr } from "@pi/domain/trust";
import { formatDateTime } from "@pi/domain/format";
import { reportProblems } from "@pi/domain/report";
import { useOpsJobs } from "@/lib/operations/ops-store";
import { useReports } from "@/lib/reports/report-store";
import { sampleInspectors } from "@/lib/sample/sample-operations";

const open: JobStatus[] = ["REQUESTED", "SCHEDULED", "IN_PROGRESS", "SUBMITTED", "QA_REVIEW", "APPROVED"];

function hoursBetween(a: string, b: string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 3_600_000;
}

/** First time the audit log shows this job reaching a step, if it did. */
function reachedAt(job: OpsJob, words: string): string | null {
  return job.audit.find((e) => e.action.toLowerCase().includes(words))?.at ?? null;
}

/** Staff dashboard (SSOT 140.4): what needs action now, and how the operation is running. */
export default function Dashboard() {
  const { jobs, ready } = useOpsJobs();
  const { all: reports } = useReports();
  if (!ready) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  const active = jobs.filter((j) => open.includes(j.status));
  const counts = open.map((s) => ({ status: s, n: jobs.filter((j) => j.status === s).length }));
  const toSchedule = jobs.filter((j) => j.status === "REQUESTED" && j.payment === "PAID");
  const unpaid = jobs.filter((j) => j.payment === "PENDING" && j.status !== "CANCELLED");
  const refunds = jobs.filter((j) => j.payment === "REFUND_PENDING");
  const qaQueue = jobs.filter((j) => j.status === "SUBMITTED" || j.status === "QA_REVIEW");
  const toDeliver = jobs.filter((j) => j.status === "APPROVED");

  const delivered = jobs.filter((j) => j.status === "DELIVERED");
  const turnaround = delivered
    .map((j) => {
      const end = reachedAt(j, "deliver");
      return end ? hoursBetween(j.requestedAt, end) : null;
    })
    .filter((h): h is number => h !== null);
  const avgTurnaround = turnaround.length ? turnaround.reduce((a, b) => a + b, 0) / turnaround.length : null;
  const pipelineValue = active.filter((j) => j.payment === "PAID").reduce((n, j) => n + j.priceInr, 0);

  const load = sampleInspectors.map((i) => ({
    ...i,
    jobs: active.filter((j) => j.inspectorId === i.id && (j.status === "SCHEDULED" || j.status === "IN_PROGRESS")).length,
  }));

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">DASHBOARD</p>
          <h1>Operations today</h1>
        </div>
        <span className="sample-tag">Sample data · saved in this browser</span>
      </header>

      <section className="ops-stats" aria-label="Jobs by status">
        {counts.map((c) => (
          <Link key={c.status} href="/ops" className="ops-stat">
            <span>{statusLabel[c.status]}</span>
            <strong>{c.n}</strong>
          </Link>
        ))}
      </section>

      <div className="ops-grid-dash">
        <Queue title="Ready to schedule" empty="Nothing waiting." jobs={toSchedule} note={(j) => `Paid · ${j.customerNotes || "no customer note"}`} />
        <Queue title="QA queue" empty="No reports waiting for QA." jobs={qaQueue} note={(j) => {
          const r = reports[j.id];
          if (!r) return `${statusLabel[j.status]} · no report draft`;
          const n = reportProblems(r).length;
          return `${statusLabel[j.status]} · ${n === 0 ? "report ready" : `${n} report check${n === 1 ? "" : "s"} open`}`;
        }} href={(j) => `/reports/${j.id}`} />
        <Queue title="Approved, not delivered" empty="Nothing to deliver." jobs={toDeliver} note={() => "Deliver to the customer"} />
        <Queue title="Payments pending" empty="No pending payments." jobs={unpaid} note={(j) => `${paymentLabel[j.payment]} · ${formatInr(j.priceInr)}`} />
        <Queue title="Refunds to complete" empty="No refunds pending." jobs={refunds} note={(j) => `${paymentLabel[j.payment]} · ${formatInr(j.priceInr)}`} />

        <section className="ops-panel">
          <h2>Running</h2>
          <dl className="ops-facts">
            <div><dt>Open jobs</dt><dd>{active.length}</dd></div>
            <div><dt>Paid work in progress</dt><dd>{formatInr(pipelineValue)}</dd></div>
            <div><dt>Average request → delivery</dt><dd>{avgTurnaround === null ? "Not enough data" : `${Math.round(avgTurnaround)} hours (${turnaround.length} job${turnaround.length === 1 ? "" : "s"})`}</dd></div>
          </dl>
          <h3 className="ops-subhead">Inspector load (scheduled or in progress)</h3>
          <ul className="ops-load">
            {load.map((i) => (
              <li key={i.id}>
                <span>{i.name} · {i.city}</span>
                <meter min={0} max={4} value={i.jobs} aria-label={`${i.name} jobs`} />
                <strong>{i.jobs}</strong>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}

function Queue({ title, empty, jobs, note, href }: { title: string; empty: string; jobs: OpsJob[]; note: (j: OpsJob) => string; href?: (j: OpsJob) => string }) {
  return (
    <section className="ops-panel">
      <h2>{title} ({jobs.length})</h2>
      {jobs.length === 0 ? (
        <p className="ops-muted">{empty}</p>
      ) : (
        <ul className="ops-queue">
          {jobs.map((j) => (
            <li key={j.id}>
              <Link href={href ? href(j) : `/ops/jobs/${j.id}`}>
                <span className="ops-card-id">{j.id}</span> {j.propertyTitle} · {j.city}
              </Link>
              <small>{note(j)} · requested {formatDateTime(j.requestedAt)}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
