"use client";

import Link from "next/link";
import { useState } from "react";
import { statusLabel } from "@pi/domain/operations";
import { useOpsJobs } from "@/lib/operations/ops-store";
import { SAMPLE_TODAY } from "@/lib/sample/sample-operations";
import { useInspectors } from "@/lib/inspectors/inspectors-store";
import { usingApi } from "@/lib/api/client";

const DAYS = 14;

function dayKey(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD
}

function addDays(iso: string, n: number): Date {
  const d = new Date(`${iso}T00:00:00+05:30`);
  d.setDate(d.getDate() + n);
  return d;
}

/** Two-week schedule by inspector (SSOT 140.4), plus jobs still waiting for a slot. Times are IST. */
export default function Schedule() {
  const { jobs, ready } = useOpsJobs();
  const { inspectors } = useInspectors(jobs);
  // Sample jobs are dated January 2026; with the API, start from today.
  const today = usingApi ? dayKey(new Date()) : SAMPLE_TODAY;
  const [start, setStart] = useState(() => dayKey(addDays(today, -3)));
  if (!ready) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  const days = Array.from({ length: DAYS }, (_, i) => addDays(start, i));
  const scheduled = jobs.filter((j) => j.scheduledAt && j.status !== "CANCELLED");
  const waiting = jobs.filter((j) => j.status === "REQUESTED");
  const rows = [...inspectors.map((i) => ({ id: i.id, label: `${i.name} · ${i.cities.join(", ")}`, away: i.unavailable })), { id: "", label: "Unassigned", away: [] as { from: string; to: string; reason: string }[] }];
  const shift = (n: number) => setStart(dayKey(addDays(start, n)));

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">SCHEDULE · IST</p>
          <h1>Next {DAYS} days</h1>
        </div>
        <div className="ops-head-actions">
          {!usingApi && <span className="sample-tag">Sample data · January 2026</span>}
          <button type="button" className="ops-button ops-button--ghost" onClick={() => shift(-7)}>← Week</button>
          <button type="button" className="ops-button ops-button--ghost" onClick={() => setStart(dayKey(addDays(today, -3)))}>{usingApi ? "Today" : "Sample today"}</button>
          <button type="button" className="ops-button ops-button--ghost" onClick={() => shift(7)}>Week →</button>
        </div>
      </header>

      <div className="ops-schedule-wrap">
        <table className="ops-schedule">
          <thead>
            <tr>
              <th scope="col">Inspector</th>
              {days.map((d) => (
                <th key={d.toISOString()} scope="col" className={dayKey(d) === today ? "is-today" : ""}>
                  {d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" })}
                  <br />
                  {d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id || "none"}>
                <th scope="row">{r.label}</th>
                {days.map((d) => {
                  const here = scheduled.filter((j) => (j.inspectorId ?? "") === r.id && dayKey(new Date(j.scheduledAt as string)) === dayKey(d));
                  const away = r.away.find((u) => u.from <= dayKey(d) && dayKey(d) <= u.to);
                  return (
                    <td key={d.toISOString()} className={`${dayKey(d) === today ? "is-today" : ""}${away ? " is-away" : ""}`}>
                      {away && <small className="ops-away">Away{away.reason ? ` · ${away.reason}` : ""}</small>}
                      {here.map((j) => (
                        <Link key={j.id} href={`/ops/jobs/${j.id}`} className="ops-slot">
                          <strong>{new Date(j.scheduledAt as string).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}</strong>
                          <span>{j.id}</span>
                          <small>{statusLabel[j.status]}</small>
                        </Link>
                      ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="ops-panel">
        <h2>Waiting for a slot ({waiting.length})</h2>
        {waiting.length === 0 ? (
          <p className="ops-muted">Every requested job is scheduled.</p>
        ) : (
          <ul className="ops-queue">
            {waiting.map((j) => (
              <li key={j.id}>
                <Link href={`/ops/jobs/${j.id}`}><span className="ops-card-id">{j.id}</span> {j.propertyTitle} · {j.city}</Link>
                <small>{j.payment === "PAID" ? "Paid" : "Payment pending"} · {j.customerNotes || "no customer note"}</small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
