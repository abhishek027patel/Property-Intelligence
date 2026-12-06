import RequirePermission from "@/components/shell/require-permission";
import IntegrationsView from "@/components/management/integrations";

export default function Page() {
  return <RequirePermission permission="integrations.view"><IntegrationsView /></RequirePermission>;
}
