import RequirePermission from "@/components/shell/require-permission";
import SettingsView from "@/components/management/settings";

export default function Page() {
  return <RequirePermission permission="settings.manage"><SettingsView /></RequirePermission>;
}
