"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ChecklistItem, InspectionJob } from "@pi/domain/inspection";
import { api, usingApi } from "@/lib/api/client";
import { getInspectionJob, residentialChecklist } from "@/lib/sample/sample-inspection";
import InspectionApp from "./inspection-app";

/** Loads the job and its checklist (API or sample), then opens the inspection. */
export default function JobLoader({ jobId }: { jobId: string }) {
  const sample = usingApi ? null : getInspectionJob(jobId);
  const [data, setData] = useState<{ job: InspectionJob; checklist: ChecklistItem[] } | null>(sample ? { job: sample, checklist: residentialChecklist } : null);
  const [error, setError] = useState<string | null>(!usingApi && !sample ? "Job not found." : null);

  useEffect(() => {
    if (!usingApi) return;
    Promise.all([api<InspectionJob[]>("/v1/inspector/jobs"), api<ChecklistItem[]>(`/v1/inspector/jobs/${encodeURIComponent(jobId)}/checklist`)])
      .then(([jobs, checklist]) => {
        const job = jobs.data.find((j) => j.id === jobId);
        if (!job) setError("This job is not assigned to you.");
        else setData({ job, checklist: checklist.data });
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load the job"));
  }, [jobId]);

  if (error) {
    return (
      <div className="insp-shell">
        <p className="insp-banner insp-banner--bad" role="alert">{error}</p>
        <p className="insp-page"><Link href="/inspector">← Jobs</Link></p>
      </div>
    );
  }
  if (!data) return <div className="insp-shell"><p className="insp-loading">Loading job…</p></div>;
  return <InspectionApp job={data.job} checklist={data.checklist} />;
}
