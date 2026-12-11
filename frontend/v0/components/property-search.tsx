'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Command, FileText, Home, Search, ShieldCheck } from 'lucide-react'

const records = [
  { type: 'Property', title: 'Moss House', meta: 'PI-02481 · Kalyani Nagar, Pune', href: '/property/PI-02481/intelligence', icon: Home },
  { type: 'Property', title: 'The Courtyard Apartment', meta: 'PI-01892 · Indiranagar, Bengaluru', href: '/property/PI-01892/intelligence', icon: Home },
  { type: 'Property', title: 'Riverside Plot', meta: 'PI-03114 · Aluva, Kochi', href: '/property/PI-03114/intelligence', icon: Home },
  { type: 'Report', title: 'Moss House property report', meta: 'Decision-ready report · updated 2h ago', href: '/property/PI-02481/report', icon: FileText },
  { type: 'Passport', title: 'Moss House property passport', meta: 'Ownership record · updated yesterday', href: '/property/PI-02481/passport', icon: ShieldCheck },
]

export function PropertySearch() {
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); document.getElementById('global-search')?.focus() } }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [])
  const results = useMemo(() => records.filter((record) => `${record.type} ${record.title} ${record.meta}`.toLowerCase().includes(query.toLowerCase())), [query])
  return <main className="workspace-shell search-workspace"><header className="workspace-header"><Link className="workspace-brand" href="/dashboard"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link><Link className="workspace-back" href="/dashboard">Back to dashboard <ArrowUpRight size={14} /></Link></header><section className="search-hero"><span className="dashboard-kicker">GLOBAL SEARCH / ⌘ K</span><h1>Find the property<br /><em>behind the question.</em></h1><p>Search across properties, IDs, reports and passports. Every result keeps the full context close.</p><div className={`global-search-box ${focused ? 'focused' : ''}`}><Search size={18} /><input id="global-search" value={query} onFocus={() => setFocused(true)} onChange={(event) => setQuery(event.target.value)} placeholder="Search property, address, ID, report..." /><kbd><Command size={11} /> K</kbd></div><div className="search-results"><div className="search-results-head"><span>{query ? `${results.length} results` : 'Suggested places'}</span><span>ENTER TO OPEN</span></div>{results.length ? results.map(({ type, title, meta, href, icon: Icon }) => <a className="search-result" href={href} key={`${type}-${title}`}><span className="search-result-icon"><Icon size={16} /></span><span><small>{type}</small><strong>{title}</strong><em>{meta}</em></span><ArrowUpRight size={15} /></a>) : <div className="search-empty">No property, report, or passport matched that search.</div>}</div></section></main>
}
