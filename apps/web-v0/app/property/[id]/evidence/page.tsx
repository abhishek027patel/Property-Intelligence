import { notFound } from 'next/navigation'
import PropertyEvidence from '@/components/property-evidence'
import { getPropertyById } from '@/lib/properties'

export default async function EvidencePage({ params }: { params: Promise<{ id: string }> }) {
  const property = getPropertyById((await params).id)
  if (!property) notFound()
  return <PropertyEvidence property={property} />
}
