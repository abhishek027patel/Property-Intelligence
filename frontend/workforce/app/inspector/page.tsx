import Link from "next/link";
import JobList from "@/components/inspector/job-list";
import SampleTag from "@/components/inspector/sample-tag";

/** Assigned jobs: this inspector's jobs from the API, or sample jobs when no API is configured. */
export default function InspectorJobsPage() {
  return (
    <div className="insp-shell">
      <header className="insp-bar">
        <Link href="/" className="insp-back">
          PI
        </Link>
        <strong>Inspector</strong>
        <SampleTag />
      </header>
      <main className="insp-page">
        <h1>Assigned jobs</h1>
        <p className="insp-muted">Your work is saved on this device as you go, including when you are offline, and syncs to operations when connected.</p>
        <JobList />
      </main>
    </div>
  );
}
