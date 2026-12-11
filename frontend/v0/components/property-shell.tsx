'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import type { PropertySummary, PropertyWorkspace } from '@pi/domain/property'
import { formatDateTime } from '@pi/domain/format'
import { ChevronRight, LockKeyhole, Search } from 'lucide-react'
import { CUSTOMER_ACCOUNTS } from '@/lib/config'
import { customerAuth, initials, useCustomer } from '@/lib/auth'
import { useWorkspace } from '@/lib/data'
import { Skeleton } from './motion/skeleton'

export type PropertySection = 'Intelligence' | 'Health report' | 'Evidence' | 'Documents' | 'Cost' | 'Decision' | 'Passport' | 'Renovation' | 'Assistant'

const sections: { label: PropertySection; path: string }[] = [
  { label: 'Intelligence', path: 'intelligence' },
  { label: 'Health report', path: 'report' },
  { label: 'Evidence', path: 'evidence' },
  { label: 'Documents', path: 'documents' },
  { label: 'Cost', path: 'cost' },
  { label: 'Decision', path: 'decision' },
  { label: 'Passport', path: 'passport' },
  { label: 'Renovation', path: 'renovation' },
  { label: 'Assistant', path: 'assistant' },
]

/** Labels illustrative records (AGENTS.md: sample figures must be visibly labelled). */
export function SampleTag({ show }: { show: boolean }) {
  return show ? <span className="v0-sample-tag">SAMPLE DATA</span> : null
}

function Avatar() {
  const { signedIn, name } = useCustomer()
  if (signedIn) return <Link className="pi-avatar" href="/profile" aria-label="Your profile">{initials(name)}</Link>
  if (!CUSTOMER_ACCOUNTS) return null
  return <button className="pi-avatar-signin" onClick={() => void customerAuth.signIn()}>Sign in</button>
}

export function TopBar({ id, active }: { id: string; active: string }) {
  return (
    <header className="pi-topbar">
      <Link className="pi-brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link>
      <div className="pi-breadcrumb"><Link href="/dashboard">Properties</Link><ChevronRight /><span>{id}</span><ChevronRight /><strong>{active}</strong></div>
      <div className="pi-top-actions"><span className="pi-secure"><LockKeyhole /> Private workspace</span><Link className="pi-icon-button" href="/search" aria-label="Search"><Search /></Link><Avatar /></div>
    </header>
  )
}

type SidebarProps = { active: PropertySection; status: string } & ({ workspace: PropertyWorkspace } | { property: PropertySummary; isSample: boolean; lastUpdated: string | null })

export function PropertySidebar(props: SidebarProps) {
  const { active, status } = props
  const p = 'workspace' in props ? props.workspace.property : props.property
  const isSample = 'workspace' in props ? props.workspace.isSample : props.isSample
  const lastUpdated = 'workspace' in props ? props.workspace.lastUpdated : props.lastUpdated
  return (
    <aside className="evidence-sidebar">
      <span className="pi-overline">PROPERTY / {p.id}</span>
      <h1>{p.title}</h1>
      <p>{p.location}</p>
      <span className="pi-status"><span /> {status}</span>
      <SampleTag show={isSample} />
      <nav aria-label="Property sections">
        {sections.map((s) => (
          <Link key={s.path} className={active === s.label ? 'active' : ''} aria-current={active === s.label ? 'page' : undefined} href={`/property/${encodeURIComponent(p.id)}/${s.path}`}>{s.label} <ChevronRight /></Link>
        ))}
      </nav>
      {lastUpdated && <div className="pi-sidebar-foot"><span>LAST UPDATED</span><strong>{formatDateTime(lastUpdated)}</strong></div>}
    </aside>
  )
}

/** Loads the workspace and shows loading, signed-out and error states; renders `children` once it is ready. */
export function WithWorkspace({ id, active, children }: { id: string; active: PropertySection; children: (w: PropertyWorkspace) => ReactNode }) {
  const load = useWorkspace(id)
  if (load.state === 'ready') return <>{children(load.data)}</>
  return (
    <main className="pi-shell">
      <TopBar id={id} active={active} />
      <section className="v0-state">
        {load.state === 'loading' && (
          <div role="status" aria-label="Loading the property">
            <Skeleton className="motion-sk-line" /><Skeleton className="motion-sk-line" /><Skeleton className="motion-sk-line short" />
          </div>
        )}
        {load.state === 'signed-out' && (
          <>
            <span className="pi-overline">PRIVATE PROPERTY</span>
            <h1>Sign in to open {id}.</h1>
            <p>Reports are visible only to the customer who booked the inspection.</p>
            {CUSTOMER_ACCOUNTS ? <button className="pi-light-button" onClick={() => void customerAuth.signIn()}>Sign in</button> : <Link className="pi-light-button" href="/property/PI-IND-2026-000184/intelligence">See the sample property</Link>}
          </>
        )}
        {load.state === 'error' && (
          <>
            <span className="pi-overline">NOT AVAILABLE</span>
            <h1>This property could not be opened.</h1>
            <p role="alert">{load.message}</p>
            <Link className="pi-light-button" href="/dashboard">Back to your properties</Link>
          </>
        )}
      </section>
    </main>
  )
}
