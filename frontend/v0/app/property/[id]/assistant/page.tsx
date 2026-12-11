import { PropertyAssistant } from '@/components/property-assistant'

export const metadata = { title: 'Assistant | Property Intelligence' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyAssistant id={decodeURIComponent((await params).id)} />
}
