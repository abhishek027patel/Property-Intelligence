import RequirePermission from "@/components/shell/require-permission";
import Inspectors from "@/components/admin/inspectors";

export default function InspectorsPage() {
  return (
    <RequirePermission permission="inspectors.view">
      <Inspectors />
    </RequirePermission>
  );
}
