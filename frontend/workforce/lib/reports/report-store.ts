"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { emptyDraft, reportProblems, type DraftSystem, type ReportDraft } from "@pi/domain/report";
import type { OpsJob } from "@pi/domain/operations";
import type { Severity } from "@pi/domain/trust";
import { sampleReportDraft } from "@/lib/sample/sample-report";
import type { ReportCorrection } from "@pi/domain/report-corrections";
import type { InspectionCorrection } from "@pi/domain/inspection-handoff";
import { api, apiEvery, ApiError, usingApi } from "@/lib/api/client";

/**
 * Report drafts. API: /v1/admin/reports (versions kept on the server, If-Match on save).
 * Sample: kept in this browser. The sample draft for JOB-2041 leaves the Documents coverage note empty on
 * purpose, so the approval check has something to catch.
 */

export type ReportSummary = { jobId: string; version: number; updatedAt: string; updatedBy: string; openChecks: number };
export type VersionInfo = { version: number; savedAt: string; savedBy: string };
type Entry = { report: ReportDraft | null; etag: string | null; versions: VersionInfo[]; /** The inspection was corrected after this report was last saved. */ correction?: InspectionCorrection | null; /** Coverage as the inspector recorded it. */ inspected?: DraftSystem[] | null; after?: Corrections; loaded: boolean; error: string | null };
type State = { summaries: Record<string, ReportSummary>; summariesLoaded: boolean; byJob: Record<string, Entry> };
/** Mistakes reported after approval, and the copy being corrected (then `report` is that copy). */
type Corrections = { revision: { openedAt: string; openedBy: string; approvedVersion: number } | null; corrections: ReportCorrection[] };
export type SaveResult = { ok: true } | { ok: false; reason: string };

const KEY = "pi.workforce.reports.v1";
const listeners = new Set<() => void>();
const SERVER: State = { summaries: {}, summariesLoaded: false, byJob: {} };
let state: State | null = null;

function emit(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

function readSample(): Record<string, ReportDraft> {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Record<string, ReportDraft>) : { "JOB-2041": sampleReportDraft() };
  } catch {
    return { "JOB-2041": sampleReportDraft() };
  }
}

function sampleState(drafts: Record<string, ReportDraft>): State {
  const summaries: Record<string, ReportSummary> = {};
  const byJob: Record<string, Entry> = {};
  for (const [id, d] of Object.entries(drafts)) {
    summaries[id] = { jobId: id, version: d.version, updatedAt: d.updatedAt, updatedBy: d.updatedBy, openChecks: reportProblems(d).length };
    byJob[id] = { report: d, etag: null, versions: [{ version: d.version, savedAt: d.updatedAt, savedBy: d.updatedBy }], loaded: true, error: null };
  }
  return { summaries, summariesLoaded: true, byJob };
}

function writeSample(drafts: Record<string, ReportDraft>) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(drafts));
  } catch {
    /* storage unavailable */
  }
  emit(sampleState(drafts));
}

function snapshot(): State {
  if (state) return state;
  state = usingApi ? SERVER : sampleState(readSample());
  if (usingApi) void loadSummaries();
  return state;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

function reason(e: unknown): string {
  if (e instanceof ApiError) return e.problems.length ? `${e.message} ${e.problems.slice(0, 3).join(" · ")}` : e.message;
  return "Something went wrong. Try again.";
}

async function loadSummaries() {
  try {
    const data = await apiEvery<ReportSummary>("/v1/admin/reports");
    emit({ ...snapshot(), summaries: Object.fromEntries(data.map((s) => [s.jobId, s])), summariesLoaded: true });
  } catch {
    emit({ ...snapshot(), summariesLoaded: true });
  }
}

type ApiReport = { report: ReportDraft; problems: string[]; versions: VersionInfo[]; correction?: InspectionCorrection | null; inspected?: DraftSystem[] | null } & Partial<Corrections>;
const correctionsOf = (d: ApiReport): Corrections => ({ revision: d.revision ?? null, corrections: d.corrections ?? [] });

function setEntry(jobId: string, entry: Entry) {
  const s = snapshot();
  const summaries = entry.report
    ? { ...s.summaries, [jobId]: { jobId, version: entry.report.version, updatedAt: entry.report.updatedAt, updatedBy: entry.report.updatedBy, openChecks: reportProblems(entry.report).length } }
    : s.summaries;
  emit({ ...s, summaries, byJob: { ...s.byJob, [jobId]: entry } });
}

async function loadReport(jobId: string) {
  try {
    const { data, etag } = await api<ApiReport>(`/v1/admin/reports/${encodeURIComponent(jobId)}`);
    setEntry(jobId, { report: data.report, etag, versions: data.versions, correction: data.correction ?? null, inspected: data.inspected ?? null, after: correctionsOf(data), loaded: true, error: null });
  } catch (e) {
    const missing = e instanceof ApiError && e.status === 404;
    setEntry(jobId, { report: null, etag: null, versions: [], loaded: true, error: missing ? null : reason(e) });
  }
}

/** After a decision elsewhere: the report is read again when a screen needs it. */
export function forgetReport(jobId: string): void {
  const s = snapshot();
  const { [jobId]: _old, ...byJob } = s.byJob;
  emit({ ...s, byJob });
}

/** Open checks per job, for lists and the dashboard. */
export function useReportSummaries() {
  const s = useSyncExternalStore(subscribe, snapshot, () => SERVER);
  const reset = useCallback(() => {
    if (!usingApi) writeSample({ "JOB-2041": sampleReportDraft() });
  }, []);
  return { summaries: s.summaries, ready: s.summariesLoaded, reset };
}

export function useReport(jobId: string) {
  const s = useSyncExternalStore(subscribe, snapshot, () => SERVER);
  const entry = s.byJob[jobId];
  useEffect(() => {
    if (usingApi && !entry) void loadReport(jobId);
  }, [jobId, entry]);

  /** Starts a draft from the inspection: one finding per QA item. */
  const start = useCallback(async (job: OpsJob, by: string): Promise<SaveResult> => {
    if (usingApi) {
      try {
        const { data, etag } = await api<ApiReport>(`/v1/admin/reports/${encodeURIComponent(job.id)}`, { method: "POST" });
        setEntry(job.id, { report: data.report, etag, versions: data.versions, loaded: true, error: null });
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: reason(e) };
      }
    }
    const d = emptyDraft(job.id, job.propertyId, job.propertyTitle, job.city, by);
    d.inspectedOn = job.scheduledAt ? job.scheduledAt.slice(0, 10) : null;
    d.findings = job.qa.map((q) => ({
      id: q.findingId, title: q.title, system: "Structure", location: "", summary: "",
      severity: (["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(q.severity) ? q.severity : "MEDIUM") as Severity,
      confidenceBand: "MEDIUM", confidenceBasis: "", verification: "INSPECTOR_OBSERVED", needsQuote: false,
      estimateMin: null, estimateMax: null, recommendation: "", professionalReview: "NOT_REQUIRED",
    }));
    writeSample({ ...readSample(), [job.id]: d });
    return { ok: true };
  }, []);

  /** Saves a new version. On the API this fails with a clear message if someone else saved first. */
  const save = useCallback(async (draft: ReportDraft, by: string): Promise<SaveResult> => {
    if (usingApi) {
      const current = snapshot().byJob[draft.jobId];
      const { inspectedOn, decisionSignal, summary, nextSteps, basis, systems, findings } = draft;
      try {
        const { data, etag } = await api<ApiReport>(`/v1/admin/reports/${encodeURIComponent(draft.jobId)}`, {
          method: "PUT",
          body: { inspectedOn, decisionSignal, summary, nextSteps, basis, systems, findings },
          headers: current?.etag ? { "if-match": current.etag } : {},
        });
        setEntry(draft.jobId, { report: data.report, etag, versions: data.versions, inspected: current?.inspected ?? null, after: correctionsOf(data), loaded: true, error: null });
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: reason(e) };
      }
    }
    const all = readSample();
    const now = new Date().toISOString();
    writeSample({ ...all, [draft.jobId]: { ...draft, version: (all[draft.jobId]?.version ?? 0) + 1, updatedAt: now, updatedBy: by } });
    return { ok: true };
  }, []);

  const reload = useCallback(() => (usingApi ? loadReport(jobId) : Promise.resolve()), [jobId]);

  return {
    report: entry?.report ?? null,
    versions: entry?.versions ?? [],
    correction: entry?.correction ?? null,
    inspected: entry?.inspected ?? null,
    revision: entry?.after?.revision ?? null,
    corrections: entry?.after?.corrections ?? [],
    ready: usingApi ? entry?.loaded === true : true,
    error: entry?.error ?? null,
    start,
    save,
    reload,
  };
}
