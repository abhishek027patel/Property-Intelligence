import { PropertyIntelligence } from '@/components/property-intelligence'

export const metadata = { title: 'Property intelligence | Property Intelligence' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyIntelligence id={decodeURIComponent((await params).id)} />
}
