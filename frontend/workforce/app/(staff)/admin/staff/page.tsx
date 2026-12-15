import RequirePermission from "@/components/shell/require-permission";
import StaffAdmin from "@/components/admin-console/staff-admin";

export default function Page() {
  return <RequirePermission permission="staff.manage"><StaffAdmin /></RequirePermission>;
}
