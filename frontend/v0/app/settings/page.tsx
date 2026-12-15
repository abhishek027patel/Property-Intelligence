import { SettingsPage } from '@/components/auth-experience'

type Props = { searchParams: Promise<{ tab?: string }> }

const tabs = ['Notifications', 'Privacy', 'Security', 'Help'] as const

export default async function SettingsRoute({ searchParams }: Props) {
  const { tab } = await searchParams
  const name = tab ? tab.charAt(0).toUpperCase() + tab.slice(1) : 'Notifications'
  const active = (tabs as readonly string[]).includes(name) ? (name as (typeof tabs)[number]) : 'Notifications'
  return <SettingsPage active={active} />
}
