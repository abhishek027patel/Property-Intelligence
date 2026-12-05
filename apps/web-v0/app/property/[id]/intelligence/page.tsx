import { notFound } from 'next/navigation'
import { PropertyIntelligence } from '@/components/property-intelligence'
import { getPropertyById } from '@/lib/properties'

export default async function PropertyIntelligencePage({ params }: { params: Promise<{ id: string }> }) {
  const property = getPropertyById((await params).id)
  if (!property) notFound()
  return <PropertyIntelligence property={property} />
}
