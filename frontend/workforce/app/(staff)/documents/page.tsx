import RequirePermission from "@/components/shell/require-permission";
import DocumentsQueue from "@/components/documents/documents-queue";

export default function DocumentsPage() {
  return <RequirePermission permission="documents.review"><DocumentsQueue /></RequirePermission>;
}
