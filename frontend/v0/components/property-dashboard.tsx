'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { MissingDocument } from '@pi/domain/property'
import { attentionItems, nextAction } from '@pi/domain/customer-views'
import { formatInr } from '@pi/domain/trust'
import { formatDate, formatDateTime } from '@pi/domain/format'
import { ArrowUpRight, Bell, CalendarDays, ClipboardCheck, GitCompare, Home, Plus, Search, Settings, UserRound } from 'lucide-react'
import { CUSTOMER_ACCOUNTS } from '@/lib/config'
import { customerAuth, initials, useCustomer } from '@/lib/auth'
import { customerApi, errorText, type MyProperty } from '@/lib/api'
import { SAMPLE_PROPERTY_ID, useMyProperties } from '@/lib/data'

const nav = [
  { label: 'Overview', href: '/dashboard', Icon: Home },
  { label: 'Search', href: '/search', Icon: Search },
  { label: 'Compare', href: '/compare', Icon: GitCompare },
  { label: 'Add a property', href: '/properties/new', Icon: Plus },
  { label: 'Profile', href: '/profile', Icon: UserRound },
  { label: 'Settings', href: '/settings', Icon: Settings },
] as const

const statusText: Record<MyProperty['jobs'][number]['status'], string> = { REQUESTED: 'Requested', SCHEDULED: 'Scheduled', IN_PROGRESS: 'Inspection under way', SUBMITTED: 'Report being prepared', QA_REVIEW: 'In quality review', APPROVED: 'Being delivered', DELIVERED: 'Report delivered', CANCELLED: 'Cancelled' }

export function DashboardSidebar({ active }: { active: string }) {
  const { name, email, signedIn } = useCustomer()
  return <aside className="dashboard-sidebar">
    <Link className="dashboard-brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link>
    {signedIn && <div className="dashboard-profile"><div className="profile-avatar">{initials(name)}</div><div><strong>{name || 'Your account'}</strong><span>{email ?? ''}</span></div></div>}
    <nav aria-label="Dashboard navigation">{nav.map(({ label, href, Icon }) => <Link key={label} href={href} className={active === label ? 'active' : ''} aria-current={active === label ? 'page' : undefined}><Icon size={16} /><span>{label}</span></Link>)}</nav>
    {signedIn && <div className="sidebar-foot"><button className="dashboard-signout" onClick={() => void customerAuth.signOut()}>Sign out</button></div>}
  </aside>
}

export function PropertyDashboard() {
  const { signedIn, rows, error, reload } = useMyProperties()
  const { name } = useCustomer()
  const [missing, setMissing] = useState<Record<string, MissingDocument[]>>({})
  const [paying, setPaying] = useState<string | null>(null)
  const [payError, setPayError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    if (!rows) return
    void Promise.allSettled(rows.map((p) => customerApi.documents(p.id).then((d) => [p.id, d.missing] as const))).then((r) => setMissing(Object.fromEntries(r.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : [])))))
  }, [rows])

  if (!CUSTOMER_ACCOUNTS || !signedIn) return <SignedOutDashboard />
  const pay = async (jobId: string) => {
    setPaying(jobId)
    setPayError(null)
    try { window.location.assign(await customerApi.paymentLink(jobId)) } catch (e) { setPayError(errorText(e)); setPaying(null) }
  }
  const list = rows ?? []
  const attention = attentionItems(list, missing)
  const filtered = list.filter((p) => `${p.id} ${p.title} ${p.location}`.toLowerCase().includes(query.toLowerCase()))
  const upcoming = list.flatMap((p) => p.jobs.filter((j) => j.status === 'SCHEDULED' && j.scheduledAt).map((j) => ({ p, j }))).sort((a, b) => (a.j.scheduledAt ?? '').localeCompare(b.j.scheduledAt ?? ''))
  const first = name.split(' ')[0]

  return <main className="dashboard-shell">
    <DashboardSidebar active="Overview" />
    <section className="dashboard-content">
      <header className="dashboard-header"><div><span className="dashboard-kicker">OVERVIEW / {formatDate(new Date().toISOString()).toUpperCase()}</span><h1>{first ? `Hello, ${first}.` : 'Your properties.'}</h1><p>Where each property stands, and what to do next.</p></div><div className="dashboard-header-actions"><Link className="dashboard-add" href="/properties/new"><Plus size={16} /> Add property</Link></div></header>
      {error && <p className="v0-alert" role="alert">{error} <button className="quiet-action" onClick={reload}>Try again</button></p>}
      {payError && <p className="v0-alert" role="alert">{payError}</p>}
      {rows === null && !error && <p className="dashboard-loading" role="status">Loading your properties…</p>}
      {attention.length > 0 && <div className="dashboard-alert" role="region" aria-label="Needs your attention"><div className="alert-icon"><Bell size={16} /></div><div><strong>{attention.length === 1 ? 'One thing needs your attention' : `${attention.length} things need your attention`}</strong>{attention.map((a) => <p key={`${a.propertyId}-${a.kind}`}>{a.title} ({a.propertyId}): {a.text}.</p>)}</div></div>}
      {rows && rows.length === 0 && <section className="dashboard-card"><span className="dashboard-kicker">GET STARTED</span><h2>Add the home you are considering.</h2><p>Share a listing link or address, book an independent inspection, and get a Property Health Report.</p><div className="dashboard-empty-actions"><Link className="dashboard-add" href="/properties/new"><Plus size={16} /> Add a property</Link><Link className="quiet-action" href={`/property/${SAMPLE_PROPERTY_ID}/intelligence`}>See a sample report <ArrowUpRight size={14} /></Link></div></section>}
      {rows && rows.length > 0 && <section className="dashboard-section"><div className="section-heading"><div><span className="dashboard-kicker">YOUR PROPERTIES / {String(rows.length).padStart(2, '0')}</span><h2>The properties you&apos;re watching.</h2></div><div className="dashboard-tools"><div className="dashboard-search"><Search size={15} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter properties" aria-label="Filter properties" /></div></div></div>
        <div className="property-card-grid">{filtered.map((p) => { const a = nextAction(p); const job = [...p.jobs].sort((x, y) => y.requestedAt.localeCompare(x.requestedAt))[0]; const open = p.reportAvailable ? `/property/${encodeURIComponent(p.id)}/intelligence` : `/property/${encodeURIComponent(p.id)}/documents`; return <article className={`property-dashboard-card ${a.kind === 'OPEN_REPORT' ? 'blue' : a.kind === 'PAY' ? 'attention' : 'sage'}`} key={p.id}><div className="property-card-image property-card-image--plain"><span>{a.label}</span><b>{p.type}</b></div><div className="property-card-body"><div className="property-card-title"><div><span>{p.id}</span><h3>{p.title}</h3><p>{p.location}</p></div></div><div className="property-card-meta"><span>{job ? `${job.product} · ${statusText[job.status]}` : 'No inspection booked'}</span><span>Added {formatDate(p.createdAt)}</span></div>{a.kind === 'PAY' && <button className="dashboard-add" disabled={paying === a.jobId} onClick={() => void pay(a.jobId)}>{paying === a.jobId ? 'Opening payment…' : `${a.label} online`}</button>}{a.kind === 'BOOK' && <Link href={`/properties/new?book=${encodeURIComponent(p.id)}`}>{a.label} <ArrowUpRight size={14} /></Link>}<Link href={open}>{p.reportAvailable ? 'Open property' : 'Documents'} <ArrowUpRight size={14} /></Link></div></article> })}</div></section>}
      {upcoming.length > 0 && <div className="dashboard-grid dashboard-bottom-grid"><section className="dashboard-card inspections-card"><div className="card-heading"><div><span className="dashboard-kicker">UP NEXT</span><h2>Scheduled inspections</h2></div><CalendarDays size={17} /></div>{upcoming.map(({ p, j }) => <div className="inspection-date" key={j.id}><ClipboardCheck size={18} /><p><b>{j.product}</b><small>{p.title} · {formatDateTime(j.scheduledAt!)} · {formatInr(j.priceInr)}</small></p></div>)}</section></div>}
    </section>
  </main>
}

function SignedOutDashboard() {
  const { loading } = useCustomer()
  if (loading) return <main className="dashboard-shell"><DashboardSidebar active="Overview" /><section className="dashboard-content"><p className="dashboard-loading" role="status">Checking your sign-in…</p></section></main>
  return <main className="dashboard-shell"><DashboardSidebar active="Overview" /><section className="dashboard-content"><section className="v0-state"><span className="dashboard-kicker">YOUR PROPERTIES</span><h1>Sign in to see your properties.</h1><p>Track inspections, documents and your Property Health Reports.</p>{CUSTOMER_ACCOUNTS ? <button className="dashboard-add" onClick={() => void customerAuth.signIn('/dashboard')}>Sign in or create an account</button> : <p>Accounts are not open yet.</p>}<Link className="quiet-action" href={`/property/${SAMPLE_PROPERTY_ID}/intelligence`}>See a sample report <ArrowUpRight size={14} /></Link></section></section></main>
}
