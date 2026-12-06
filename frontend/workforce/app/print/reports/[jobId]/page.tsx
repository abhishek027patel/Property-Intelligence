import SignInGate from "@/components/shell/sign-in-gate";
import RequirePermission from "@/components/shell/require-permission";
import ReportPrint from "@/components/reports/report-print";
import "@/styles/report-print.css";

/** Print view: no staff navigation, light page for paper and PDF. */
export default async function ReportPrintPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  return (
    <SignInGate>
      <RequirePermission permission="jobs.view">
        <ReportPrint jobId={jobId} />
      </RequirePermission>
    </SignInGate>
  );
}
