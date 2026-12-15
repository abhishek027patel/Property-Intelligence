import RequirePermission from "@/components/shell/require-permission";
import SiteAdmin from "@/components/admin-console/site-admin";

export default function Page() {
  return <RequirePermission permission="settings.manage"><SiteAdmin /></RequirePermission>;
}
