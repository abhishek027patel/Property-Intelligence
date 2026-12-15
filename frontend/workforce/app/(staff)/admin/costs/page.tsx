import RequirePermission from "@/components/shell/require-permission";
import CostLibraryAdmin from "@/components/admin-console/cost-library-admin";

export default function Page() {
  return <RequirePermission permission="settings.manage"><CostLibraryAdmin /></RequirePermission>;
}
