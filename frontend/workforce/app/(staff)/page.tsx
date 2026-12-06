import RequirePermission from "@/components/shell/require-permission";
import Dashboard from "@/components/dashboard/dashboard";

export default function DashboardPage() {
  return (
    <RequirePermission permission="jobs.view">
      <Dashboard />
    </RequirePermission>
  );
}
