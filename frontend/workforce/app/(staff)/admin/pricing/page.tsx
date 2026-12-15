import RequirePermission from "@/components/shell/require-permission";
import PricingAdmin from "@/components/admin-console/pricing-admin";

export default function Page() {
  return <RequirePermission permission="settings.manage"><PricingAdmin /></RequirePermission>;
}
