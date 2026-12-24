"use client";

import Link from "next/link";
import type { OpsJob } from "@pi/domain/operations";
import { paymentLabel, RECENT_DAYS, statusLabel } from "@pi/domain/operations";
import { dashboardMetrics, OPEN_STATUSES } from "@pi/domain/metrics";
import { formatInr } from "@pi/domain/trust";
import { exactInr } from "@pi/domain/payments";
import { formatDateTime } from "@pi/domain/format";
import { useOpsJobs } from "@/lib/operations/ops-store";
import { useReportSummaries } from "@/lib/reports/report-store";
import { useInspectors } from "@/lib/inspectors/inspectors-store";

/** Staff dashboard (SSOT 140.4, 107): what needs action now, and how the operation is running. Same numbers as GET /v1/admin/metrics. */
export default function Dashboard() {
  const { jobs, ready, error, source } = useOpsJobs();
  const { summaries: reports } = useReportSummaries();
  const { inspectors } = useInspectors(jobs);
  if (error && jobs.length === 0) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{error}</p></main>;
  if (!ready) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  const m = dashboardMetrics(jobs, inspectors.map((i) => i.id));
  const pick = (ids: string[]) => ids.map((id) => jobs.find((j) => j.id === id)).filter((j): j is OpsJob => j !== undefined);
  const counts = OPEN_STATUSES.map((s) => ({ status: s, n: m.byStatus[s] }));
  const load = m.inspectorLoad.map((l) => ({ ...l, inspector: inspectors.find((i) => i.id === l.inspectorId) }));

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">DASHBOARD</p>
          <h1>Operations today</h1>
        </div>
        {source === "sample" && <span className="sample-tag">Sample data · saved in this browser</span>}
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
        <Queue title="Ready to schedule" empty="Nothing waiting." jobs={pick(m.readyToSchedule)} note={(j) => `Paid · ${j.customerNotes || "no customer note"}`} />
        <Queue title="QA queue" empty="No reports waiting for QA." jobs={pick(m.qaQueue)} note={(j) => {
          const r = reports[j.id];
          if (!r) return `${statusLabel[j.status]} · no report draft`;
          const n = r.openChecks;
          return `${statusLabel[j.status]} · ${n === 0 ? "report ready" : `${n} report check${n === 1 ? "" : "s"} open`}`;
        }} href={(j) => `/reports/${j.id}`} />
        <Queue title="Approved, not delivered" empty="Nothing to deliver." jobs={pick(m.toDeliver)} note={() => "Deliver to the customer"} />
        <Queue title="Payments pending" empty="No pending payments." jobs={pick(m.paymentsPending)} note={(j) => `${paymentLabel[j.payment]} · ${formatInr(j.priceInr)}`} />
        {jobs.some((j) => j.paymentReview) && <Queue title="Payments to check" empty="" jobs={jobs.filter((j) => j.paymentReview)} note={(j) => `${j.paymentReview?.reason ?? ""} ${exactInr(j.paymentReview?.amountInr ?? 0)}`} />}
        <Queue title="Refunds to complete" empty="No refunds pending." jobs={pick(m.refundsPending)} note={(j) => `${paymentLabel[j.payment]} · ${formatInr(j.priceInr)}`} />

        <section className="ops-panel">
          <h2>Running</h2>
          <dl className="ops-facts">
            <div><dt>Open jobs</dt><dd>{m.openJobs}</dd></div>
            <div><dt>Paid work in progress</dt><dd>{formatInr(m.paidWorkInProgressInr)}</dd></div>
            <div><dt>Average request → delivery{source === "api" ? `, last ${RECENT_DAYS} days` : ""}</dt><dd>{m.turnaroundHours.average === null ? "Not enough data" : `${m.turnaroundHours.average} hours (${m.turnaroundHours.jobs} job${m.turnaroundHours.jobs === 1 ? "" : "s"})`}</dd></div>
          </dl>
          <h3 className="ops-subhead">Inspector load (scheduled or in progress)</h3>
          <ul className="ops-load">
            {load.map((l) => (
              <li key={l.inspectorId}>
                <span>{l.inspector?.name ?? l.inspectorId} · {l.inspector?.cities.join(", ")}</span>
                <meter min={0} max={Math.max(4, (l.inspector?.dailyCapacity ?? 2) * 2)} value={l.active} aria-label={`${l.inspector?.name ?? l.inspectorId} active jobs`} />
                <strong>{l.active}</strong>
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
