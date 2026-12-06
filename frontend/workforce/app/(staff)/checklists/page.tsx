import RequirePermission from "@/components/shell/require-permission";
import ChecklistList from "@/components/checklists/checklist-list";

export default function ChecklistsPage() {
  return <RequirePermission permission="jobs.view"><ChecklistList /></RequirePermission>;
}
