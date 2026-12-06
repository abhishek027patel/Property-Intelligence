import OpsJobView from "@/components/ops/ops-job";

export default async function OpsJobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  return <OpsJobView jobId={jobId} />;
}
