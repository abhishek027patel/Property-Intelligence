import { notFound } from "next/navigation";
import InspectionApp from "@/components/inspector/inspection-app";
import { getInspectionJob, residentialChecklist } from "@/lib/sample/sample-inspection";

export default async function InspectionJobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const job = getInspectionJob(jobId);
  if (!job) notFound();
  return <InspectionApp job={job} checklist={residentialChecklist} />;
}
