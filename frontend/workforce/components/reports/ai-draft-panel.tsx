"use client";

import { useState } from "react";
import type { AiReportDraft } from "@pi/domain/ai-report-draft";
import type { DraftFinding, ReportDraft } from "@pi/domain/report";
import { formatDateTime } from "@pi/domain/format";
import { api, ApiError, usingApi } from "@/lib/api/client";

/**
 * AI report draft (SSOT 84, 5, 25). The model suggests wording from the current draft; nothing is applied until
 * the reviewer clicks "Use", and nothing is saved until they save the report. Severity, verification, coverage
 * and estimates are never suggested: they stay the reviewer's decision.
 */
export default function AiDraftPanel({
  jobId,
  draft,
  onApply,
  onApplyFinding,
}: {
  jobId: string;
  draft: ReportDraft;
  onApply: (patch: Partial<ReportDraft>) => void;
  onApplyFinding: (id: string, patch: Partial<DraftFinding>) => void;
}) {
  const [suggestion, setSuggestion] = useState<(AiReportDraft & { basedOnVersion: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState<Set<string>>(new Set());
  if (!usingApi) return null;

  const prepare = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api<{ basedOnVersion: number; suggestion: AiReportDraft }>(`/v1/admin/reports/${encodeURIComponent(jobId)}/ai-draft`, { method: "POST" });
      setSuggestion({ ...data.suggestion, basedOnVersion: data.basedOnVersion });
      setUsed(new Set());
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const mark = (key: string) => setUsed(new Set([...used, key]));
  const useAll = () => {
    if (!suggestion) return;
    // One combined change: separate updates would each start from the same draft and overwrite each other.
    const byId = new Map(suggestion.findings.map((f) => [f.id, f]));
    onApply({
      decisionSignal: suggestion.decisionSignal,
      summary: suggestion.summary,
      nextSteps: suggestion.nextSteps,
      findings: draft.findings.map((f) => {
        const s = byId.get(f.id);
        return s ? { ...f, summary: s.summary, recommendation: s.recommendation, confidenceBasis: s.confidenceBasis } : f;
      }),
    });
    setUsed(new Set(["decisionSignal", "summary", "nextSteps", ...suggestion.findings.map((f) => f.id)]));
  };

  const field = (key: "decisionSignal" | "summary" | "nextSteps", label: string) =>
    suggestion && (
      <div className="ai-draft__item">
        <strong>{label}</strong>
        <p>{suggestion[key]}</p>
        <button type="button" className="ops-button ops-button--small ops-button--ghost" disabled={used.has(key)} onClick={() => { onApply({ [key]: suggestion[key] }); mark(key); }}>
          {used.has(key) ? "Used" : "Use"}
        </button>
      </div>
    );

  return (
    <section className="ops-panel ai-draft">
      <h2>AI draft</h2>
      <p className="ops-muted">Suggested wording from this draft&apos;s findings and coverage. Severity, verification, coverage and estimates stay yours. Check every sentence before saving.</p>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <button type="button" className="ops-button" disabled={busy} onClick={() => void prepare()}>{busy ? "Drafting…" : suggestion ? "Draft again" : "Draft wording"}</button>
      {suggestion && (
        <div className="ai-draft__body">
          <p className="ai-review__flag">AI suggestion · not verified · {suggestion.model} · {formatDateTime(suggestion.createdAt)}</p>
          {suggestion.basedOnVersion !== draft.version && <p className="ops-message ops-message--bad">Drafted from version {suggestion.basedOnVersion}; the report has changed since. Draft again if the findings changed.</p>}
          {suggestion.warnings.length > 0 && <ul className="ai-review__warnings">{suggestion.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          <button type="button" className="ops-button ops-button--small" onClick={useAll}>Use all suggestions</button>
          {field("decisionSignal", "Decision signal")}
          {field("summary", "Executive summary")}
          {field("nextSteps", "What to do next")}
          {suggestion.findings.map((s) => {
            const finding = draft.findings.find((f) => f.id === s.id);
            if (!finding) return null;
            return (
              <div key={s.id} className="ai-draft__item">
                <strong>{s.id} · {finding.title || "Untitled finding"}</strong>
                <p><b>Observation:</b> {s.summary}</p>
                <p><b>Recommendation:</b> {s.recommendation}</p>
                <p><b>Confidence basis:</b> {s.confidenceBasis}</p>
                <button type="button" className="ops-button ops-button--small ops-button--ghost" disabled={used.has(s.id)} onClick={() => { onApplyFinding(s.id, { summary: s.summary, recommendation: s.recommendation, confidenceBasis: s.confidenceBasis }); mark(s.id); }}>
                  {used.has(s.id) ? "Used" : "Use"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
