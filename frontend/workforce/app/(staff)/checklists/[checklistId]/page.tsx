import RequirePermission from "@/components/shell/require-permission";
import ChecklistEditor from "@/components/checklists/checklist-editor";

export default async function ChecklistPage({ params }: { params: Promise<{ checklistId: string }> }) {
  const { checklistId } = await params;
  return <RequirePermission permission="jobs.view"><ChecklistEditor checklistId={checklistId} /></RequirePermission>;
}
