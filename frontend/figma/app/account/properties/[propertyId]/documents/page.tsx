import type { Metadata } from "next";
import PropertyDocuments from "@/components/account/property-documents";
import "@/styles/account.css";

export const metadata: Metadata = { title: "Property documents — Property Intelligence" };

export default async function DocumentsPage({ params }: { params: Promise<{ propertyId: string }> }) {
  const { propertyId } = await params;
  return <PropertyDocuments propertyId={propertyId} />;
}
