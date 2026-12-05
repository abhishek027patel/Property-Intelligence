import { notFound } from 'next/navigation'
import { PropertyReport } from '@/components/property-report'
import { getPropertyById } from '@/lib/properties'

export default async function PropertyReportPage({ params }: { params: Promise<{ id: string }> }) {
  const property = getPropertyById((await params).id)
  if (!property) notFound()
  return <PropertyReport property={property} />
}
