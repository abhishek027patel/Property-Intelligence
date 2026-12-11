import { PropertyCost } from '@/components/property-cost-decision'

export const metadata = { title: 'Cost | Property Intelligence' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyCost id={decodeURIComponent((await params).id)} />
}
