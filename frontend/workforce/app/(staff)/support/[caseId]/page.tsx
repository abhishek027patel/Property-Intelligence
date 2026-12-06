import RequirePermission from "@/components/shell/require-permission";
import SupportCaseView from "@/components/support/support-case";

export default async function SupportCasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  return <RequirePermission permission="support.handle"><SupportCaseView caseId={caseId} /></RequirePermission>;
}
