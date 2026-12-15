import RequirePermission from "@/components/shell/require-permission";
import PrivacyRequests from "@/components/privacy/privacy-requests";

export default function Page() {
  return <RequirePermission permission="privacy.manage"><PrivacyRequests /></RequirePermission>;
}
