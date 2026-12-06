import Link from "next/link";
import { formatDateTime } from "@pi/domain/format";
import { sampleJobs } from "@/lib/sample/sample-inspection";

/** Assigned jobs. Sample data until the inspection service and inspector sign-in exist. */
export default function InspectorJobsPage() {
  return (
    <div className="insp-shell">
      <header className="insp-bar">
        <Link href="/" className="insp-back">
          PI
        </Link>
        <strong>Inspector</strong>
        <span className="sample-tag">Sample jobs</span>
      </header>
      <main className="insp-page">
        <h1>Assigned jobs</h1>
        <p className="insp-muted">Your work is saved on this device as you go, including when you are offline.</p>
        <ul className="insp-jobs">
          {sampleJobs.map((job) => (
            <li key={job.id}>
              <Link href={`/inspector/jobs/${job.id}`}>
                <span className="insp-kicker">
                  {job.id} · {formatDateTime(job.scheduledAt)}
                </span>
                <strong>{job.propertyTitle}</strong>
                <small>{job.address}</small>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
