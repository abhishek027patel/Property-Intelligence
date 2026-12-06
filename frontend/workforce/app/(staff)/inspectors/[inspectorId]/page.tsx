import RequirePermission from "@/components/shell/require-permission";
import InspectorEditor from "@/components/admin/inspector-editor";

export default async function InspectorPage({ params }: { params: Promise<{ inspectorId: string }> }) {
  const { inspectorId } = await params;
  return (
    <RequirePermission permission="inspectors.view">
      <InspectorEditor inspectorId={inspectorId} />
    </RequirePermission>
  );
}
