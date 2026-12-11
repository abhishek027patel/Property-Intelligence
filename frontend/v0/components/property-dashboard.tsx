'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useState } from 'react'
import { ArrowUpRight, Bell, BookOpen, CalendarDays, ChevronRight, ClipboardCheck, FileText, Home, MoreHorizontal, Plus, Search, ShieldCheck, Sparkles, Wrench } from 'lucide-react'

const properties = [
  { id: 'PI-02481', name: 'Moss House', location: 'Kalyani Nagar, Pune', assessed: 5, status: 'Needs review', tone: 'sage', image: '/property-hero.png', detail: '3 open findings', updated: 'Updated 2h ago' },
  { id: 'PI-01892', name: 'The Courtyard Apartment', location: 'Indiranagar, Bengaluru', assessed: 6, status: 'Healthy', tone: 'blue', image: '/property-hero.png', detail: 'Passport current', updated: 'Updated yesterday' },
  { id: 'PI-03114', name: 'Riverside Plot', location: 'Aluva, Kochi', assessed: 0, status: 'Attention', tone: 'attention', image: '/property-hero.png', detail: 'Inspection due', updated: 'Updated 4d ago' },
]

const nav = [
  ['Overview', Home], ['My Properties', BookOpen], ['Inspections', ClipboardCheck], ['Reports', FileText], ['Passports', ShieldCheck], ['Projects', Wrench], ['Saved Properties', Sparkles], ['Notifications', Bell],
] as const

/** Systems assessed out of six — coverage, not a health score (SSOT 10). */
function HealthRing({ value }: { value: number }) {
  return <div className="dashboard-health" title={`${value} of 6 systems assessed`}><svg viewBox="0 0 42 42" aria-hidden="true"><circle className="health-track" cx="21" cy="21" r="17" /><circle className="health-progress" cx="21" cy="21" r="17" pathLength={100} style={{ strokeDasharray: `${Math.round((value / 6) * 100)} 100` }} /></svg><strong>{value}/6</strong></div>
}

export function PropertyDashboard() {
  const [active, setActive] = useState('Overview')
  const [query, setQuery] = useState('')
  const filtered = properties.filter((property) => `${property.name} ${property.location}`.toLowerCase().includes(query.toLowerCase()))

  return <main className="dashboard-shell">
    <aside className="dashboard-sidebar">
      <Link className="dashboard-brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link>
      <div className="dashboard-profile"><div className="profile-avatar">AS</div><div><strong>Arjun Shah</strong><span>Private portfolio</span></div><MoreHorizontal size={15} /></div>
      <nav aria-label="Dashboard navigation">{nav.map(([label, Icon]) => <button key={label} className={active === label ? 'active' : ''} aria-current={active === label ? 'true' : undefined} onClick={() => setActive(label)}><Icon size={16} /><span>{label}</span>{label === 'Notifications' && <i>2</i>}</button>)}</nav>
      <div className="sidebar-foot"><span>SYSTEMS ASSESSED</span><strong>11 <small>/ 18</small></strong><div className="sidebar-meter"><i /></div><p>Across 3 properties</p></div>
    </aside>

    <section className="dashboard-content">
      <header className="dashboard-header"><div><span className="dashboard-kicker">{active.toUpperCase()} / 20 OCTOBER 2026</span><h1>Good morning, Arjun.</h1><p>Here&apos;s what your properties are telling you.</p></div><div className="dashboard-header-actions"><button className="icon-button" aria-label="Notifications"><Bell size={17} /><i>2</i></button><Link className="dashboard-add" href="/properties/new"><Plus size={16} /> Add property</Link></div></header>

      <div className="dashboard-alert"><div className="alert-icon"><Bell size={16} /></div><div><strong>One action needs your attention</strong><p>Moss House has an inspection finding that has been open for 12 days.</p></div><button>Review finding <ArrowUpRight size={14} /></button></div>

      <div className="dashboard-grid dashboard-top-grid"><section className="dashboard-card portfolio-health-card"><div className="card-heading"><div><span className="dashboard-kicker">YOUR PORTFOLIO</span><h2>Property health</h2></div><button className="quiet-action">View all <ChevronRight size={14} /></button></div><div className="health-summary"><HealthRing value={81} /><div><strong>Stable, with room to act.</strong><p>Two properties are healthy. One has active findings worth reviewing.</p></div></div><div className="health-breakdown"><span><i className="dot sage" /> Healthy <b>1</b></span><span><i className="dot blue" /> Good <b>1</b></span><span><i className="dot attention" /> Attention <b>1</b></span></div></section><section className="dashboard-card recommendation-card"><div className="card-heading"><div><span className="dashboard-kicker">RECOMMENDED NEXT</span><h2>Keep the record current.</h2></div><Sparkles size={17} /></div><p>Capture the recent waterproofing work at Moss House so future decisions start with the full story.</p><Link href="/property/PI-02481/passport">Update property passport <ArrowUpRight size={14} /></Link></section></div>

      <section className="dashboard-section"><div className="section-heading"><div><span className="dashboard-kicker">YOUR PROPERTIES / 03</span><h2>The properties you&apos;re watching.</h2></div><div className="dashboard-tools"><div className="dashboard-search"><Search size={15} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search properties" aria-label="Search properties" /></div><button className="quiet-action">Sort <ChevronRight size={14} /></button></div></div><div className="property-card-grid">{filtered.map((property) => <article className={`property-dashboard-card ${property.tone}`} key={property.id}><div className="property-card-image"><Image src={property.image} alt="" width={1376} height={768} sizes="(min-width: 1280px) 30vw, (min-width: 640px) 50vw, 100vw" /><span>{property.status}</span><button aria-label={`More options for ${property.name}`}><MoreHorizontal size={16} /></button></div><div className="property-card-body"><div className="property-card-title"><div><span>{property.id}</span><h3>{property.name}</h3><p>{property.location}</p></div><HealthRing value={property.assessed} /></div><div className="property-card-meta"><span>{property.detail}</span><span>{property.updated}</span></div><a href={`/property/${property.id}/intelligence`}>Open property <ArrowUpRight size={14} /></a></div></article>)}</div></section>

      <div className="dashboard-grid dashboard-bottom-grid"><section className="dashboard-card activity-card"><div className="card-heading"><div><span className="dashboard-kicker">RECENT ACTIVITY</span><h2>What changed.</h2></div><button className="quiet-action">See all <ChevronRight size={14} /></button></div><div className="activity-list"><div><span className="activity-symbol report"><FileText size={15} /></span><p><strong>Property report generated</strong><small>Moss House · 2 hours ago</small></p><ChevronRight size={15} /></div><div><span className="activity-symbol passport"><ShieldCheck size={15} /></span><p><strong>Passport updated</strong><small>The Courtyard Apartment · Yesterday</small></p><ChevronRight size={15} /></div><div><span className="activity-symbol inspect"><ClipboardCheck size={15} /></span><p><strong>Inspection scheduled</strong><small>Riverside Plot · 24 October</small></p><ChevronRight size={15} /></div></div></section><section className="dashboard-card inspections-card"><div className="card-heading"><div><span className="dashboard-kicker">UP NEXT</span><h2>Active inspections</h2></div><CalendarDays size={17} /></div><div className="inspection-date"><strong>24</strong><span>OCT<br />2026</span><p><b>Independent inspection</b><small>Riverside Plot · 10:00 AM</small></p></div><Link href="/property/PI-03114/evidence">View inspection details <ArrowUpRight size={14} /></Link></section></div>
    </section>
  </main>
}
