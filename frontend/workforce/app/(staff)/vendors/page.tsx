import RequirePermission from "@/components/shell/require-permission";
import VendorsList from "@/components/vendors/vendors-list";

export default function VendorsPage() {
  return <RequirePermission permission="vendors.view"><VendorsList /></RequirePermission>;
}
