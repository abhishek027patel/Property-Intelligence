import { PropertyReport } from '@/components/property-report'

export const metadata = { title: 'Property Health Report | Property Intelligence' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyReport id={decodeURIComponent((await params).id)} />
}
