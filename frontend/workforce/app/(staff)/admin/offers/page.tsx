import RequirePermission from "@/components/shell/require-permission";
import OffersAdmin from "@/components/admin-console/offers-admin";

export default function Page() {
  return <RequirePermission permission="settings.manage"><OffersAdmin /></RequirePermission>;
}
