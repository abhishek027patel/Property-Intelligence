import RequirePermission from "@/components/shell/require-permission";
import CustomersSearch from "@/components/customers/customers-search";

export default function CustomersPage() {
  return <RequirePermission permission="customers.view"><CustomersSearch /></RequirePermission>;
}
