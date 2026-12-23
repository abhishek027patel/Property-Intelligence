import RequirePermission from "@/components/shell/require-permission";
import ProductRecord from "@/components/catalogue/product-record";

/** "new" starts an empty entry. */
export default async function ProductPage({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params;
  return <RequirePermission permission="catalog.manage"><ProductRecord key={productId} productId={productId === "new" ? null : productId} /></RequirePermission>;
}
