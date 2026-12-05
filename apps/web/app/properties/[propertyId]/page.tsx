import { redirect } from "next/navigation";

export default async function PropertyIndex({ params }: { params: Promise<{ propertyId: string }> }) {
  const { propertyId } = await params;
  redirect(`/properties/${encodeURIComponent(propertyId)}/report`);
}
