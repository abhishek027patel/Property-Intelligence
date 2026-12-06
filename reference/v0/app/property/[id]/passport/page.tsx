import { notFound } from 'next/navigation'
import { PropertyPassport } from '@/components/property-passport'
import { getPropertyById } from '@/lib/properties'

export default async function PassportPage({ params }: { params: Promise<{ id: string }> }) {
  const property = getPropertyById((await params).id)
  if (!property) notFound()
  return <PropertyPassport property={property} />
}

export const metadata = { title: 'Property Passport | Property Intelligence', description: 'A persistent history of evidence, documents, inspections, projects, and warranties.' }
