import RequirePermission from "@/components/shell/require-permission";
import VendorRecord from "@/components/vendors/vendor-record";

export default async function VendorPage({ params }: { params: Promise<{ vendorId: string }> }) {
  const { vendorId } = await params;
  return <RequirePermission permission="vendors.view"><VendorRecord vendorId={vendorId} /></RequirePermission>;
}
