import RequirePermission from "@/components/shell/require-permission";
import PropertyRecord from "@/components/customers/property-record";

export default async function PropertyRecordPage({ params }: { params: Promise<{ propertyId: string }> }) {
  const { propertyId } = await params;
  return <RequirePermission permission="customers.view"><PropertyRecord propertyId={propertyId} /></RequirePermission>;
}
