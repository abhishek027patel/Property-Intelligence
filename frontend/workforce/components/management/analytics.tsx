"use client";

import { useState } from "react";
import type { Analytics, AiUsageRow } from "@pi/domain/analytics";
import { formatInr } from "@pi/domain/trust";
import { outcomeLabel, type DisputeOutcome } from "@pi/domain/support";
import { useApi, usingApi } from "@/lib/api/use-api";
import { useStaffRole } from "@/lib/auth/roles";
import NeedsApi from "@/components/shell/needs-api";
import { TableScroll } from "@/components/shell/table-scroll";

const PERIODS: { label: string; days: number | null }[] = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
  { label: "All time", days: null },
];

/** Management analytics (SSOT 107, 140.5 W3). Counts, not scores; money in INR. */
export default function AnalyticsView() {
  const { can } = useStaffRole();
  const [days, setDays] = useState<number | null>(30);
  const [now] = useState(() => Date.now());
  const from = days ? new Date(now - days * 86_400_000).toISOString().slice(0, 10) : null;
  const q = from ? `?from=${from}` : "";
  const { data, error } = useApi<Analytics>(`/v1/admin/analytics${q}`);
  const showAi = can("settings.manage") || can("integrations.view");
  const ai = useApi<{ rows: AiUsageRow[]; totalEstimatedCostInr: number; unpricedCalls: number; pricesSetFor: number }>(showAi ? `/v1/admin/ai-usage${q}` : null);
  if (!usingApi) return <NeedsApi title="Analytics" />;

  const f = data?.funnel;
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
  return (
    <main className="ops-page">
      <header className="ops-head">
        <div><p className="ops-kicker">ANALYTICS</p><h1>How the business is running</h1></div>
        <div className="ops-head-actions" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.label} type="button" className={`ops-button ops-button--small${days === p.days ? "" : " ops-button--ghost"}`} aria-pressed={days === p.days} onClick={() => setDays(p.days)}>{p.label}</button>
          ))}
        </div>
      </header>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      {data && f && (
        <>
          <section className="ops-panel">
            <h2>Funnel</h2>
            <ol className="ops-funnel">
              {[
                ["Properties added", f.propertiesAdded, null],
                ["Inspections requested", f.inspectionsRequested, f.propertiesAdded],
                ["Paid", f.paid, f.inspectionsRequested],
                ["Inspected", f.inspected, f.paid],
                ["Report delivered", f.delivered, f.inspected],
              ].map(([label, n, prev]) => (
                <li key={String(label)}><span>{label}</span><strong>{n}</strong><small>{prev === null ? "" : `${pct(Number(n), Number(prev))} of previous step`}</small></li>
              ))}
            </ol>
            <p className="ops-muted">Cancelled: {f.cancelled}. Based on when each inspection was requested.</p>
          </section>
          <div className="ops-grid-dash">
            <section className="ops-panel">
              <h2>Money</h2>
              <dl className="ops-facts">
                <div><dt>Received</dt><dd>{formatInr(data.money.receivedInr)}</dd></div>
                <div><dt>Refunded</dt><dd>{formatInr(data.money.refundedInr)} ({data.money.refunds})</dd></div>
                <div><dt>Net</dt><dd>{formatInr(data.money.netInr)}</dd></div>
              </dl>
            </section>
            <section className="ops-panel">
              <h2>Speed and quality</h2>
              <dl className="ops-facts">
                <div><dt>Median request → delivery</dt><dd>{data.turnaroundHours.median === null ? "Not enough data" : `${data.turnaroundHours.median} h (${data.turnaroundHours.jobs} jobs)`}</dd></div>
                <div><dt>QA changes requested</dt><dd>{data.quality.changesRequested} of {data.quality.findingsReviewed} findings</dd></div>
                <div><dt>Jobs returned to inspector</dt><dd>{data.quality.returnedToInspector}</dd></div>
              </dl>
            </section>
            <section className="ops-panel">
              <h2>Disputes</h2>
              <dl className="ops-facts">
                <div><dt>Opened</dt><dd>{data.disputes.opened}</dd></div>
                <div><dt>Still open</dt><dd>{data.disputes.open}</dd></div>
                {Object.entries(data.disputes.byOutcome).map(([k, n]) => <div key={k}><dt>{outcomeLabel[k as DisputeOutcome]}</dt><dd>{n}</dd></div>)}
              </dl>
            </section>
          </div>
          <section className="ops-panel">
            <h2>By city</h2>
            <TableScroll label="By city"><table className="ops-table"><thead><tr><th>City</th><th>Requested</th><th>Delivered</th></tr></thead>
              <tbody>{data.byCity.map((c) => <tr key={c.city}><td>{c.city}</td><td>{c.requested}</td><td>{c.delivered}</td></tr>)}</tbody>
            </table></TableScroll>
          </section>
        </>
      )}
      {showAi && ai.data && (
        <section className="ops-panel">
          <h2>AI usage and estimated cost</h2>
          <p className="ops-muted">
            Estimated {formatInr(ai.data.totalEstimatedCostInr)} from the price table in Settings
            {ai.data.unpricedCalls ? ` · ${ai.data.unpricedCalls} call(s) have no price set` : ""}. The provider&apos;s bill is the real cost.
          </p>
          <TableScroll label="AI usage and estimated cost"><table className="ops-table">
            <thead><tr><th>Feature</th><th>Provider · model</th><th>Calls</th><th>Failed</th><th>Tokens in / out</th><th>Median latency</th><th>Est. cost</th></tr></thead>
            <tbody>
              {ai.data.rows.length === 0 && <tr><td colSpan={7} className="ops-muted">No AI calls in this period.</td></tr>}
              {ai.data.rows.map((r) => (
                <tr key={`${r.feature}-${r.provider}-${r.model}`}>
                  <td>{r.feature}</td><td>{r.provider} · {r.model}</td><td>{r.calls}</td><td>{r.failed}</td>
                  <td>{r.inputTokens.toLocaleString("en-IN")} / {r.outputTokens.toLocaleString("en-IN")}</td>
                  <td>{r.medianLatencyMs === null ? "—" : `${r.medianLatencyMs} ms`}</td>
                  <td>{r.estimatedCostInr === null ? "No price" : formatInr(r.estimatedCostInr)}</td>
                </tr>
              ))}
            </tbody>
          </table></TableScroll>
        </section>
      )}
    </main>
  );
}
