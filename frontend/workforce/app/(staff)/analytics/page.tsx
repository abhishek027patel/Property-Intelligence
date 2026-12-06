import RequirePermission from "@/components/shell/require-permission";
import AnalyticsView from "@/components/management/analytics";

export default function Page() {
  return <RequirePermission permission="analytics.view"><AnalyticsView /></RequirePermission>;
}
