"use client";

import { useState } from "react";
import { isWaiting, type ReportCorrection } from "@pi/domain/report-corrections";
import NeedsApi from "@/components/shell/needs-api";
import { useApi, usingApi } from "@/lib/api/use-api";
import { correctionsChanged } from "./correction-notice";
import { CorrectionCard } from "./correction-card";

/** Every mistake reported in an approved report, what QA decided and why (the platform admin watches this page). */
export default function CorrectionsList() {
  const { data, error, loading, reload } = useApi<ReportCorrection[]>("/v1/admin/report-corrections");
  const [all, setAll] = useState(false);
  if (!usingApi) return <NeedsApi title="Report corrections" />;
  const waiting = (data ?? []).filter(isWaiting);
  const shown = all ? data ?? [] : waiting;
  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">QUALITY</p>
          <h1>Report corrections</h1>
          <p className="ops-muted">Mistakes that customers and staff reported in approved reports. QA accepts or rejects each one.</p>
        </div>
        <div className="ops-head-actions" role="group" aria-label="Show">
          <button type="button" className={`ops-button${all ? " ops-button--ghost" : ""}`} aria-pressed={!all} onClick={() => setAll(false)}>Waiting ({waiting.length})</button>
          <button type="button" className={`ops-button${all ? "" : " ops-button--ghost"}`} aria-pressed={all} onClick={() => setAll(true)}>All ({data?.length ?? 0})</button>
        </div>
      </header>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      {loading && <p className="ops-muted">Loading…</p>}
      {data && shown.length === 0 && <p className="ops-muted">{all ? "No mistakes have been reported." : "Nothing is waiting."}</p>}
      <div className="ops-corrections">
        {shown.map((c) => <CorrectionCard key={c.id} c={c} onChanged={() => { reload(); correctionsChanged(); }} />)}
      </div>
    </main>
  );
}
