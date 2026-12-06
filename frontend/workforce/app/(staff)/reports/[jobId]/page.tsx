import RequirePermission from "@/components/shell/require-permission";
import ReportEditor from "@/components/reports/report-editor";

export default async function ReportPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  return (
    <RequirePermission permission="jobs.view">
      <ReportEditor jobId={jobId} />
    </RequirePermission>
  );
}
