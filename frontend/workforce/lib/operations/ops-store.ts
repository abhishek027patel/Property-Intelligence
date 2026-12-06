"use client";

import { useCallback, useSyncExternalStore } from "react";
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
  loading ??= api<OpsJob[]>("/v1/ops/jobs")
    .then(({ data }) => emit({ jobs: data, ready: true, error: null }))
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

function failure(e: unknown): Result {
  if (e instanceof ApiError) return { ok: false, reason: e.problems.length ? `${e.message} ${e.problems.slice(0, 3).join(" · ")}` : e.message };
  return { ok: false, reason: "Something went wrong. Try again." };
}

export function useOpsJobs() {
  const { jobs, ready, error } = useSyncExternalStore(subscribe, snapshot, () => SERVER);

  /** Runs a workflow action. `actor` is recorded only for sample data; the API records the signed-in user. */
  const dispatch = useCallback(async (jobId: string, action: Action, actor: string): Promise<Result> => {
    if (usingApi) {
      try {
        const { data } = await api<OpsJob>(`/v1/ops/jobs/${encodeURIComponent(jobId)}/actions`, { method: "POST", body: action });
        emit({ jobs: snapshot().jobs.map((j) => (j.id === jobId ? data : j)), ready: true, error: null });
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
        emit({ jobs: snapshot().jobs.map((j) => (j.id === jobId ? data : j)), ready: true, error: null });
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

/** Replace one job after a write made elsewhere (e.g. recording a payment). */
export function putJob(job: OpsJob) {
  emit({ jobs: snapshot().jobs.map((j) => (j.id === job.id ? job : j)), ready: true, error: null });
}
