import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AssistantView from "@/components/layers/assistant-view";
import { getPropertyWorkspace } from "@/lib/services/property-service";

type Params = { params: Promise<{ propertyId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { propertyId } = await params;
  const workspace = await getPropertyWorkspace(propertyId);
  return { title: workspace ? `Ask PI · ${workspace.property.title} — Property Intelligence` : "Property not found" };
}

export default async function Page({ params }: Params) {
  const { propertyId } = await params;
  const workspace = await getPropertyWorkspace(propertyId);
  if (!workspace) notFound();
  return (
    <AssistantView propertyId={workspace.property.id} answers={workspace.records.assistant} />
  );
}
