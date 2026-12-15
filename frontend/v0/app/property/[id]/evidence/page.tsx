import { PropertyEvidence } from '@/components/property-evidence'

export const metadata = { title: 'Evidence | Property Intelligence' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyEvidence id={decodeURIComponent((await params).id)} />
}
