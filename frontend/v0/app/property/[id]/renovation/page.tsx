import { PropertyRenovation } from '@/components/property-renovation'

export const metadata = { title: 'Renovation | Property Intelligence' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyRenovation id={decodeURIComponent((await params).id)} />
}
