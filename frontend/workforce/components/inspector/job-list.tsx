"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { InspectionJob } from "@pi/domain/inspection";
import { formatDateTime } from "@pi/domain/format";
import { api, usingApi } from "@/lib/api/client";
import { sampleJobs } from "@/lib/sample/sample-inspection";

/** Assigned jobs: from the API (only this inspector's jobs) or the sample list. */
export default function JobList() {
  const [jobs, setJobs] = useState<InspectionJob[] | null>(usingApi ? null : sampleJobs);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!usingApi) return;
    api<InspectionJob[]>("/v1/inspector/jobs")
      .then(({ data }) => setJobs(data))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load your jobs"));
  }, []);

  if (error) return <p className="insp-banner insp-banner--bad" role="alert">{error}</p>;
  if (!jobs) return <p className="insp-loading">Loading your jobs…</p>;
  if (jobs.length === 0) return <p className="insp-muted">No jobs are assigned to you right now.</p>;
  return (
    <ul className="insp-jobs">
      {jobs.map((job) => (
        <li key={job.id}>
          <Link href={`/inspector/jobs/${job.id}`}>
            <span className="insp-kicker">
              {job.id} · {formatDateTime(job.scheduledAt)}
            </span>
            <strong>{job.propertyTitle}</strong>
            <small>{job.address}</small>
            {job.returned && <small className="insp-returned">Sent back by QA: {job.returned.reason}</small>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
