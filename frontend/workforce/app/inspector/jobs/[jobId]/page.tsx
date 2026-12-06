import JobLoader from "@/components/inspector/job-loader";

export default async function InspectionJobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  return <JobLoader jobId={jobId} />;
}
