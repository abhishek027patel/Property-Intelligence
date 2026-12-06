import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPropertyWorkspace } from "@/lib/services/property-service";
import { renderSection } from "@/lib/workspace/sections";
import { RemoteSection } from "@/components/workspace/remote-workspace";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";

type Params = { params: Promise<{ propertyId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { propertyId } = await params;
  const workspace = await getPropertyWorkspace(propertyId);
  return { title: workspace ? `Documents · ${workspace.property.title} — Property Intelligence` : "Property report — Property Intelligence" };
}

export default async function Page({ params }: Params) {
  const { propertyId } = await params;
  const workspace = await getPropertyWorkspace(propertyId);
  if (workspace) return renderSection("documents", workspace);
  if (CUSTOMER_ACCOUNTS) return <RemoteSection section="documents" />;
  notFound();
}
