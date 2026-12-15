import { PropertyDecision } from '@/components/property-cost-decision'

export const metadata = { title: 'Decision | Property Intelligence' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyDecision id={decodeURIComponent((await params).id)} />
}
