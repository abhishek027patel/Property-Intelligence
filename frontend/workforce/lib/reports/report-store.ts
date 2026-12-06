"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { ReportDraft } from "@pi/domain/report";
import { sampleReportDraft } from "@/lib/sample/sample-report";

/**
 * Report drafts kept in this browser until the Reports module exists in the backend (SSOT 140.8).
 * Note: the sample draft for JOB-2041 leaves the Documents coverage note empty on purpose, so the
 * approval check has something to catch.
 */

const KEY = "pi.workforce.reports.v1";
const listeners = new Set<() => void>();
let cache: Record<string, ReportDraft> | null = null;
const EMPTY: Record<string, ReportDraft> = {};

function read(): Record<string, ReportDraft> {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as Record<string, ReportDraft>) : { "JOB-2041": sampleReportDraft() };
  } catch {
    cache = { "JOB-2041": sampleReportDraft() };
  }
  return cache;
}

function write(next: Record<string, ReportDraft>) {
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useReports() {
  const all = useSyncExternalStore(subscribe, read, () => EMPTY);
  const save = useCallback((draft: ReportDraft, by: string) => {
    const current = read()[draft.jobId];
    write({ ...read(), [draft.jobId]: { ...draft, version: (current?.version ?? 0) + 1, updatedAt: new Date().toISOString(), updatedBy: by } });
  }, []);
  const reset = useCallback(() => write({ "JOB-2041": sampleReportDraft() }), []);
  return { all, save, reset, ready: all !== EMPTY };
}

export function useReport(jobId: string) {
  const { all, save, ready } = useReports();
  return { report: all[jobId] ?? null, save, ready };
}
