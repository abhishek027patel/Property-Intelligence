import { SettingsPage } from '@/components/auth-experience'

type Props = { searchParams: Promise<{ tab?: string }> }

export default async function SettingsRoute({ searchParams }: Props) { const { tab } = await searchParams; const active = tab ? tab.charAt(0).toUpperCase() + tab.slice(1) : 'Notifications'; return <SettingsPage active={['Notifications', 'Privacy', 'Security'].includes(active) ? active : 'Notifications'} /> }
