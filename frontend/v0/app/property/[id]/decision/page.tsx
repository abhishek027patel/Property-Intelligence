import { notFound } from 'next/navigation'
import { PropertyDecision } from '@/components/property-cost-decision'
import { getPropertyById } from '@/lib/properties'

export default async function DecisionPage({ params }: { params: Promise<{ id: string }> }) {
  const property = getPropertyById((await params).id)
  if (!property) notFound()
  return <PropertyDecision property={property} />
}

export const metadata = { title: 'Decision | Property Intelligence', description: 'Decision support for property cost, evidence, and negotiation.' }
