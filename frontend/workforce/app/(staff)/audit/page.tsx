import RequirePermission from "@/components/shell/require-permission";
import AuditLog from "@/components/admin/audit-log";

export default function AuditPage() {
  return (
    <RequirePermission permission="audit.view">
      <AuditLog />
    </RequirePermission>
  );
}
