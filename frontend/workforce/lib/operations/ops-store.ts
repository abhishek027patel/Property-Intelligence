"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { OpsJob } from "@pi/domain/operations";
import { sampleOpsJobs } from "@/lib/sample/sample-operations";
import { apply, type Action, type Result } from "@pi/domain/job-workflow";

/**
 * Operations data for the console, kept in this browser (localStorage) until the Operations service exists.
 * Shared across the board and job pages through useSyncExternalStore.
 */

const KEY = "pi.ops.jobs.v1";
const listeners = new Set<() => void>();
let cache: OpsJob[] | null = null;

function read(): OpsJob[] {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as OpsJob[]) : sampleOpsJobs();
  } catch {
    cache = sampleOpsJobs();
  }
  return cache;
}

function write(jobs: OpsJob[]) {
  cache = jobs;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(jobs));
  } catch {
    /* storage unavailable: changes last until reload */
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) {
      cache = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

const EMPTY: OpsJob[] = [];

export function useOpsJobs() {
  const jobs = useSyncExternalStore(subscribe, read, () => EMPTY);

  const dispatch = useCallback((jobId: string, action: Action, actor = "Operations (sample user)"): Result => {
    const current = read();
    const job = current.find((j) => j.id === jobId);
    if (!job) return { ok: false, reason: "Job not found." };
    const result = apply(job, action, actor, new Date().toISOString());
    if (result.ok) write(current.map((j) => (j.id === jobId ? result.job : j)));
    return result;
  }, []);

  const updateNotes = useCallback((jobId: string, internalNotes: string) => {
    write(read().map((j) => (j.id === jobId ? { ...j, internalNotes } : j)));
  }, []);

  const reset = useCallback(() => write(sampleOpsJobs()), []);

  return { jobs, dispatch, updateNotes, reset, ready: jobs !== EMPTY };
}
