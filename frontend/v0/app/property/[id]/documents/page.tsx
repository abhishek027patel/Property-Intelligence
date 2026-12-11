import PropertyDocuments from '@/components/property-documents'

export const metadata = { title: 'Documents | Property Intelligence' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyDocuments id={decodeURIComponent((await params).id)} />
}
