import { notFound } from 'next/navigation'
import { PropertyCost } from '@/components/property-cost-decision'
import { getPropertyById } from '@/lib/properties'

export default async function CostPage({ params }: { params: Promise<{ id: string }> }) {
  const property = getPropertyById((await params).id)
  if (!property) notFound()
  return <PropertyCost property={property} />
}

export const metadata = { title: 'Cost | Property Intelligence', description: 'Indicative property remediation and ownership cost ranges.' }

