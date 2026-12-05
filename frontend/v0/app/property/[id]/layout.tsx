import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { getPropertyById } from '@/lib/properties'

export default async function PropertyLayout({
  children,
  params,
}: {
  children: ReactNode
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  if (!getPropertyById(id)) notFound()

  return children
}
