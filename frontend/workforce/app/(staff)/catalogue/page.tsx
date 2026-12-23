import RequirePermission from "@/components/shell/require-permission";
import CatalogueList from "@/components/catalogue/catalogue-list";

export default function CataloguePage() {
  return <RequirePermission permission="catalog.manage"><CatalogueList /></RequirePermission>;
}
