import RequirePermission from "@/components/shell/require-permission";
import VendorWork from "@/components/vendors/vendor-work";

export default function VendorWorkPage() {
  return <RequirePermission permission="vendors.view"><VendorWork /></RequirePermission>;
}
