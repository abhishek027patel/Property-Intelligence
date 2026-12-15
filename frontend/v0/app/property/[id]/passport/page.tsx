import { PropertyPassport } from '@/components/property-passport'

export const metadata = { title: 'Property Passport | Property Intelligence' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyPassport id={decodeURIComponent((await params).id)} />
}
