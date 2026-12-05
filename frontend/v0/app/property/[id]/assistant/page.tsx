import { notFound } from 'next/navigation'
import { PropertyAssistant } from '@/components/property-assistant'
import { getPropertyById } from '@/lib/properties'

export default async function PropertyAssistantPage({ params }: { params: Promise<{ id: string }> }) {
  const property = getPropertyById((await params).id)
  if (!property) notFound()
  return <PropertyAssistant property={property} />
}
