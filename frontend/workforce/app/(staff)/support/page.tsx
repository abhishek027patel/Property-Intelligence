import RequirePermission from "@/components/shell/require-permission";
import SupportList from "@/components/support/support-list";

export default function SupportPage() {
  return <RequirePermission permission="support.handle"><SupportList /></RequirePermission>;
}
