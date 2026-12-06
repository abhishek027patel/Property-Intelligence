import RequirePermission from "@/components/shell/require-permission";
import ReportList from "@/components/reports/report-list";

export default function ReportsPage() {
  return (
    <RequirePermission permission="jobs.view">
      <ReportList />
    </RequirePermission>
  );
}
