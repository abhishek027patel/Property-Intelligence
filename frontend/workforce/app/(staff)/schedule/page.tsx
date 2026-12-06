import RequirePermission from "@/components/shell/require-permission";
import Schedule from "@/components/admin/schedule";

export default function SchedulePage() {
  return (
    <RequirePermission permission="jobs.view">
      <Schedule />
    </RequirePermission>
  );
}
