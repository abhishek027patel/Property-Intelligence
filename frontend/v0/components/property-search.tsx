'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { searchEntries, searchIndex, searchKindLabel, type SearchEntry, type SearchKind } from '@pi/domain/customer-views'
import { ArrowUpRight, ClipboardList, Command, FileText, Home, Search, ShieldCheck } from 'lucide-react'
import { CUSTOMER_ACCOUNTS } from '@/lib/config'
import { customerAuth } from '@/lib/auth'
import { useMyReports } from '@/lib/data'

const KINDS: SearchKind[] = ['property', 'finding', 'document', 'passport']
const icons = { property: Home, finding: ClipboardList, document: FileText, passport: ShieldCheck } as const

function href(e: SearchEntry, withReport: Set<string>): string {
  const id = encodeURIComponent(e.propertyId)
  if (e.kind === 'property') return withReport.has(e.propertyId) ? `/property/${id}/intelligence` : `/property/${id}/documents`
  if (e.kind === 'finding') return `/property/${id}/${e.path}`
  return `/property/${id}/${e.path}`
}

/** Search your properties and delivered reports (SSOT 131.15). Queries are not stored. */
export function PropertySearch() {
  const { signedIn, properties, workspaces, error, loading } = useMyReports()
  const [query, setQuery] = useState('')
  const [kinds, setKinds] = useState<SearchKind[]>(KINDS)
  const [focused, setFocused] = useState(false)
  useEffect(() => { const onKey = (event: KeyboardEvent) => { const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName); if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') || (event.key === '/' && !typing)) { event.preventDefault(); document.getElementById('global-search')?.focus() } }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [])
  const index = useMemo(() => searchIndex(properties ?? [], workspaces), [properties, workspaces])
  const results = useMemo(() => searchEntries(index, query, kinds), [index, query, kinds])
  const withReport = useMemo(() => new Set(workspaces.map((w) => w.property.id)), [workspaces])
  const toggle = (k: SearchKind) => setKinds((c) => (c.includes(k) ? (c.length > 1 ? c.filter((x) => x !== k) : c) : [...c, k]))

  return <main className="workspace-shell search-workspace"><header className="workspace-header"><Link className="workspace-brand" href="/dashboard"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link><Link className="workspace-back" href="/dashboard">Back to dashboard <ArrowUpRight size={14} /></Link></header><section className="search-hero"><span className="dashboard-kicker">SEARCH / ⌘ K</span><h1>Find the property<br /><em>behind the question.</em></h1><p>Search your properties and their delivered reports: findings, documents and Passport records. Searches are not saved.</p>
    {!signedIn ? <div className="v0-empty"><strong>Sign in to search your properties.</strong>{CUSTOMER_ACCOUNTS ? <button className="quiet-action" onClick={() => void customerAuth.signIn('/search')}>Sign in</button> : 'Accounts are not open yet.'}</div> : <>
    <div className={`global-search-box ${focused ? 'focused' : ''}`}><Search size={18} /><input id="global-search" value={query} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChange={(event) => setQuery(event.target.value)} placeholder="Property ID, address, finding, document…" aria-label="Search" autoComplete="off" /><kbd><Command size={11} /> K</kbd></div>
    <div className="search-filters" role="group" aria-label="Filter results">{KINDS.map((k) => <button key={k} aria-pressed={kinds.includes(k)} className={kinds.includes(k) ? 'active' : ''} onClick={() => toggle(k)}>{searchKindLabel[k]}</button>)}</div>
    {error && <p className="v0-alert" role="alert">{error}</p>}
    <div className="search-results"><div className="search-results-head" role="status" aria-live="polite"><span>{loading ? 'Loading your records…' : query ? `${results.length} result${results.length === 1 ? '' : 's'}` : 'Type to search'}</span><span>ENTER TO OPEN</span></div>{query && results.length === 0 && !loading && <div className="search-empty">Nothing matched. Try a Property ID, a room, or a system such as “plumbing”.</div>}{results.slice(0, 100).map((r, i) => { const Icon = icons[r.kind]; return <Link className="search-result" href={href(r, withReport)} key={`${r.kind}-${r.propertyId}-${r.detail}-${i}`}><span className="search-result-icon"><Icon size={16} /></span><span><small>{searchKindLabel[r.kind]}</small><strong>{r.title}</strong><em>{r.detail}</em></span><ArrowUpRight size={15} /></Link> })}</div></>}
  </section></main>
}
