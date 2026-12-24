"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { OpsJob } from "@pi/domain/operations";
import { apply, type Action, type Result } from "@pi/domain/job-workflow";
import { sampleOpsJobs } from "@/lib/sample/sample-operations";
import { api, ApiError, usingApi } from "@/lib/api/client";

/**
 * Jobs for the staff app. Two sources behind one hook:
 * - API (NEXT_PUBLIC_API_URL set): the monolith's /v1/ops endpoints; the server applies the workflow rules.
 * - Sample: kept in this browser (localStorage); the same rules run here.
 */

type State = { jobs: OpsJob[]; ready: boolean; error: string | null };

/** Jobs opened by number that are not in the current list (finished long ago), kept when the list reloads. */
const opened = new Map<string, OpsJob>();
const withOpened = (jobs: OpsJob[]) => [...jobs, ...[...opened.values()].filter((o) => !jobs.some((j) => j.id === o.id))];

const KEY = "pi.ops.jobs.v1";
const listeners = new Set<() => void>();
const SERVER: State = { jobs: [], ready: false, error: null };
let state: State | null = null;
let loading: Promise<void> | null = null;

function emit(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

function readSample(): OpsJob[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as OpsJob[]) : sampleOpsJobs();
  } catch {
    return sampleOpsJobs();
  }
}

function writeSample(jobs: OpsJob[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(jobs));
  } catch {
    /* storage unavailable: changes last until reload */
  }
  emit({ jobs, ready: true, error: null });
}

export function reloadJobs(): Promise<void> {
  if (!usingApi) {
    emit({ jobs: readSample(), ready: true, error: null });
    return Promise.resolve();
  }
  // Every open job and the recent finished ones; the server never cuts this list at a page.
  loading ??= api<OpsJob[]>("/v1/ops/jobs?view=current")
    .then(({ data }) => emit({ jobs: withOpened(data), ready: true, error: null }))
    .catch((e: unknown) => emit({ jobs: state?.jobs ?? [], ready: true, error: e instanceof Error ? e.message : "Could not load jobs" }))
    .finally(() => {
      loading = null;
    });
  return loading;
}

function snapshot(): State {
  if (state) return state;
  if (!usingApi) {
    state = { jobs: readSample(), ready: true, error: null };
    return state;
  }
  state = SERVER;
  void reloadJobs();
  return state;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (!usingApi && event.key === KEY) emit({ jobs: readSample(), ready: true, error: null });
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function failureText(e: unknown): string {
  if (e instanceof ApiError) return e.problems.length ? `${e.message} ${e.problems.slice(0, 3).join(" · ")}` : e.message;
  return "Something went wrong. Try again.";
}
const failure = (e: unknown): Result => ({ ok: false, reason: failureText(e) });

export function useOpsJobs() {
  const { jobs, ready, error } = useSyncExternalStore(subscribe, snapshot, () => SERVER);

  /** Runs a workflow action. `actor` is recorded only for sample data; the API records the signed-in user. */
  const dispatch = useCallback(async (jobId: string, action: Action, actor: string): Promise<Result> => {
    if (usingApi) {
      try {
        const { data } = await api<OpsJob>(`/v1/ops/jobs/${encodeURIComponent(jobId)}/actions`, { method: "POST", body: action });
        putJob(data);
        return { ok: true, job: data };
      } catch (e) {
        return failure(e);
      }
    }
    const current = readSample();
    const job = current.find((j) => j.id === jobId);
    if (!job) return { ok: false, reason: "Job not found." };
    const result = apply(job, action, actor, new Date().toISOString());
    if (result.ok) writeSample(current.map((j) => (j.id === jobId ? result.job : j)));
    return result;
  }, []);

  const updateNotes = useCallback(async (jobId: string, internalNotes: string): Promise<Result> => {
    if (usingApi) {
      try {
        const { data } = await api<OpsJob>(`/v1/ops/jobs/${encodeURIComponent(jobId)}/notes`, { method: "PUT", body: { internalNotes } });
        putJob(data);
        return { ok: true, job: data };
      } catch (e) {
        return failure(e);
      }
    }
    const next = readSample().map((j) => (j.id === jobId ? { ...j, internalNotes } : j));
    writeSample(next);
    const job = next.find((j) => j.id === jobId);
    return job ? { ok: true, job } : { ok: false, reason: "Job not found." };
  }, []);

  /** Puts back the sample jobs (sample mode only). */
  const reset = useCallback(() => {
    if (!usingApi) writeSample(sampleOpsJobs());
  }, []);

  return { jobs, ready, error, dispatch, updateNotes, reset, reload: reloadJobs, source: usingApi ? ("api" as const) : ("sample" as const) };
}

/** One job by its number: from the list, or asked for on its own when it is not there (finished more than 90 days ago). */
export function useOpsJob(jobId: string) {
  const all = useOpsJobs();
  const job = all.jobs.find((j) => j.id === jobId) ?? null;
  const [asked, setAsked] = useState<{ id: string; error: string | null } | null>(null);
  const ask = usingApi && all.ready && !job && asked?.id !== jobId;
  useEffect(() => {
    if (!ask) return;
    let live = true;
    api<OpsJob>(`/v1/ops/jobs/${encodeURIComponent(jobId)}`).then(
      ({ data }) => {
        opened.set(data.id, data);
        emit({ jobs: withOpened(snapshot().jobs), ready: true, error: null });
      },
      (e: unknown) => live && setAsked({ id: jobId, error: e instanceof ApiError && e.status === 404 ? null : failureText(e) }),
    );
    return () => {
      live = false;
    };
  }, [ask, jobId]);
  return { ...all, job, ready: all.ready && !ask, error: all.error ?? (asked?.id === jobId ? asked.error : null) };
}

/** Replace one job after a write made elsewhere (e.g. recording a payment). */
export function putJob(job: OpsJob) {
  if (opened.has(job.id)) opened.set(job.id, job);
  emit({ jobs: snapshot().jobs.map((j) => (j.id === job.id ? job : j)), ready: true, error: null });
}
