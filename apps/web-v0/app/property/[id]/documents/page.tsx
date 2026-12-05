import { notFound } from 'next/navigation'
import PropertyDocuments from '@/components/property-documents'
import { getPropertyById } from '@/lib/properties'

export default async function DocumentsPage({ params }: { params: Promise<{ id: string }> }) {
  const property = getPropertyById((await params).id)
  if (!property) notFound()
  return <PropertyDocuments property={property} />
}
