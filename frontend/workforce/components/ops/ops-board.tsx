"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { RECENT_DAYS, type JobStatus } from "@pi/domain/operations";
import { paymentLabel, statusLabel } from "@pi/domain/operations";
import { useOpsJobs } from "@/lib/operations/ops-store";
import { formatInr } from "@pi/domain/trust";
import { formatDateTime } from "@pi/domain/format";
import { useInspectors } from "@/lib/inspectors/inspectors-store";

const columns: JobStatus[] = ["REQUESTED", "SCHEDULED", "IN_PROGRESS", "SUBMITTED", "QA_REVIEW", "APPROVED", "DELIVERED"];

/** Operations status board (SSOT 130.22): every job, by workflow state. */
export default function OpsBoard() {
  const { jobs, reset, ready, error, source } = useOpsJobs();
  const { inspectors } = useInspectors(jobs);
  const router = useRouter();
  const [find, setFind] = useState("");
  const cancelled = jobs.filter((j) => j.status === "CANCELLED");
  const needsAction = jobs.filter((j) => j.paymentReview || (j.payment === "PENDING" && j.status !== "CANCELLED") || j.payment === "REFUND_PENDING" || j.status === "SUBMITTED" || (j.status === "REQUESTED" && j.payment === "PAID"));

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">OPERATIONS</p>
          <h1>Inspection jobs</h1>
        </div>
        <div className="ops-head-actions">
          {source === "sample" && (
            <>
              <span className="sample-tag">Sample data · saved in this browser</span>
              <button type="button" className="ops-button ops-button--ghost" onClick={reset}>
                Reset sample data
              </button>
            </>
          )}
        </div>
      </header>

      {source === "api" && (
        <form className="ops-find" role="search" onSubmit={(e) => { e.preventDefault(); const id = find.trim().toUpperCase(); if (id) router.push(`/ops/jobs/${encodeURIComponent(/^\d+$/.test(id) ? `JOB-${id}` : id)}`); }}>
          <label className="ops-field"><span>Open a job by its number</span><input className="ops-input" value={find} onChange={(e) => setFind(e.target.value)} placeholder="JOB-12345" maxLength={20} /></label>
          <button type="submit" className="ops-button ops-button--ghost" disabled={!find.trim()}>Open</button>
          <p className="ops-muted">This board lists every open job, and finished ones requested in the last {RECENT_DAYS} days.</p>
        </form>
      )}

      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      {!ready ? (
        <p className="ops-muted">Loading jobs…</p>
      ) : (
        <>
          <section className="ops-attention" aria-labelledby="ops-attention-title">
            <h2 id="ops-attention-title">Needs action ({needsAction.length})</h2>
            {needsAction.length === 0 ? (
              <p className="ops-muted">Nothing waiting.</p>
            ) : (
              <ul>
                {needsAction.map((job) => (
                  <li key={job.id}>
                    <Link href={`/ops/jobs/${job.id}`}>
                      <strong>{job.id}</strong>
                      <span>
                        {job.paymentReview ? "Check a payment" : job.payment === "PENDING"
                          ? "Take payment"
                          : job.payment === "REFUND_PENDING"
                            ? "Complete refund"
                            : job.status === "SUBMITTED"
                              ? "Start QA review"
                              : "Schedule and assign"}
                      </span>
                      <small>
                        {job.propertyTitle} · {job.city}
                      </small>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="ops-board" role="list" aria-label="Jobs by status">
            {columns.map((status) => {
              const inColumn = jobs.filter((j) => j.status === status);
              return (
                <section key={status} className="ops-column" role="listitem" aria-labelledby={`col-${status}`}>
                  <h2 id={`col-${status}`}>
                    {statusLabel[status]} <span>{inColumn.length}</span>
                  </h2>
                  {inColumn.map((job) => (
                    <Link key={job.id} href={`/ops/jobs/${job.id}`} className="ops-card">
                      <span className="ops-card-id">{job.id}</span>
                      <strong>{job.propertyTitle}</strong>
                      <small>
                        {job.city} · {job.customerName}
                      </small>
                      <small>
                        {job.product} · {formatInr(job.priceInr)}
                      </small>
                      {job.scheduledAt && <small>{formatDateTime(job.scheduledAt)}</small>}
                      {job.inspectorId && <small>{inspectors.find((i) => i.id === job.inspectorId)?.name ?? job.inspectorId}</small>}
                      <em className={`ops-pay ops-pay--${job.payment.toLowerCase()}`}>{paymentLabel[job.payment]}</em>
                    </Link>
                  ))}
                </section>
              );
            })}
          </div>

          {cancelled.length > 0 && (
            <section className="ops-cancelled">
              <h2>Cancelled ({cancelled.length})</h2>
              <ul>
                {cancelled.map((job) => (
                  <li key={job.id}>
                    <Link href={`/ops/jobs/${job.id}`}>
                      {job.id} · {job.propertyTitle} · {paymentLabel[job.payment]}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
