"use client";

import { useEffect, useState } from "react";
import { workload, type InspectorProfile, type InspectorWorkload } from "@pi/domain/inspectors";
import type { OpsJob } from "@pi/domain/operations";
import { api, usingApi } from "@/lib/api/client";
import { sampleInspectorProfiles } from "@/lib/sample/sample-operations";

export type InspectorRow = InspectorProfile & { workload: InspectorWorkload };

/** Inspector profiles with workload. API: /v1/admin/inspectors. Sample: fixed sample profiles. */
export function useInspectors(jobs: OpsJob[]) {
  const [remote, setRemote] = useState<InspectorRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Re-fetch when jobs change so workload stays current.
  const jobsKey = jobs.map((j) => `${j.id}:${j.status}:${j.inspectorId ?? ""}`).join("|");

  useEffect(() => {
    if (!usingApi) return;
    let live = true;
    api<InspectorRow[]>("/v1/admin/inspectors")
      .then(({ data }) => live && (setRemote(data), setError(null)))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not load inspectors"));
    return () => {
      live = false;
    };
  }, [jobsKey]);

  if (usingApi) return { inspectors: remote ?? [], ready: remote !== null || error !== null, error };
  return { inspectors: sampleInspectorProfiles().map((p) => ({ ...p, workload: workload(p.id, jobs) })), ready: true, error: null };
}
