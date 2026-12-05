import { notFound } from 'next/navigation'
import { PropertyRenovation } from '@/components/property-renovation'
import { getPropertyById } from '@/lib/properties'

export default async function RenovationPage({ params }: { params: Promise<{ id: string }> }) {
  const property = getPropertyById((await params).id)
  if (!property) notFound()
  return <PropertyRenovation property={property} />
}

export const metadata = { title: 'Renovation Workspace | Property Intelligence', description: 'Plan property improvements from verified health findings, with clear budgets and timelines.' }
