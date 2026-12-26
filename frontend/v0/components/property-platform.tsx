'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { watchNav } from '@pi/web-motion/nav'
import { STUDIO_URL } from '@/lib/config'
import { WordFill } from '@/components/motion/word-fill'
import { ArrowDownRight, ArrowUpRight, Check, ChevronRight, Circle, Crosshair, FileText, Menu, MoveHorizontal, Search, ShieldCheck, Sparkles, X } from 'lucide-react'

const metrics = [
  ['STRUCTURE', 'ASSESSED', '0 ISSUES'],
  ['ELECTRICAL', 'ASSESSED', '1 ISSUE'],
  ['PLUMBING', 'ASSESSED', '1 ISSUE'],
  ['DOCUMENTS', 'LIMITED', '2 GAPS'],
]

function Label({ children }: { children: React.ReactNode }) {
  return <span className="label">{children}</span>
}

function SectionIntro({ eyebrow, title, children }: { eyebrow: string; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="section-intro">
      <Label>{eyebrow}</Label>
      <h2>{title}</h2>
      {children && <div className="section-intro-copy">{children}</div>}
    </div>
  )
}

export function PropertyPlatform() {
  const [menuOpen, setMenuOpen] = useState(false)
  const router = useRouter()
  const [address, setAddress] = useState('')
  const [slider, setSlider] = useState(52)
  const navRef = useRef<HTMLElement>(null)
  // Hides the bar on scroll down and brings it back on scroll up (never while the mobile menu is open).
  useEffect(() => {
    const element = navRef.current
    return element ? watchNav(element) : undefined
  }, [])
  // Reduced motion is applied by MotionProvider's MotionConfig. Branching on the hook here would render different markup on the server and client.
  const reveal = { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, amount: 0.2 }, transition: { duration: 0.7 } }

  return (
    <main className="platform-shell">
      <header className="site-nav" ref={navRef} data-nav-pinned={menuOpen ? 'true' : undefined}>
        <a className="brand" href="#top" aria-label="Property Intelligence home"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></a>
        <nav className="desktop-nav" aria-label="Main navigation">
          {['Properties', 'Intelligence', 'How It Works', 'Services', 'For Sellers', 'Resources'].map((item) => <a key={item} href={`#${item.toLowerCase().replaceAll(' ', '-')}`}>{item}</a>)}
        </nav>
        <div className="nav-actions"><Link className="login" href="/login">Log in</Link><a className="nav-cta" href="#analyze">Get property report <ArrowUpRight size={14} /></a><button className="menu-button" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X /> : <Menu />}</button></div>
        <span className="pi-progress" aria-hidden="true" />
      </header>
      {menuOpen && <div className="mobile-menu">{['Properties', 'Intelligence', 'How It Works', 'Services', 'For Sellers', 'Resources'].map(item => <a key={item} href={`#${item.toLowerCase().replaceAll(' ', '-')}`} onClick={() => setMenuOpen(false)}>{item}<ChevronRight size={16} /></a>)}</div>}

      <section className="hero" id="top">
        <div className="hero-copy"><Label>PROPERTY INTELLIGENCE PLATFORM / 01</Label><h1 className="hero-lines"><span><span>KNOW THE PROPERTY</span></span><span><span><em>BEFORE YOU COMMIT.</em></span></span></h1><p>AI-powered clarity for every decision that starts with a property.</p><a className="button button-light" href="#analyze">Get a property report <ArrowUpRight size={16} /></a></div>
        <div className="hero-visual">
          <Image src="/property-hero.webp" alt="Contemporary concrete and glass residence" width={1376} height={768} priority sizes="(min-width: 1024px) 50vw, 100vw" />
          <div className="scan-line" />
          <div className="crosshair crosshair-a"><Crosshair size={24} /><span>18.5204° N / 73.8567° E</span></div>
          <div className="crosshair crosshair-b"><Crosshair size={24} /><span>WALL / 240 mm</span></div>
          <div className="hero-data"><span className="v0-sample-tag">SAMPLE DATA</span><div className="data-heading"><span>SYSTEMS ASSESSED</span><strong>5/6</strong></div><div className="meter"><span style={{ width: '83%' }} /></div>{metrics.map(([name, value, status]) => <div className="metric" key={name}><span>{name}</span><b>{value}</b><small className={status === 'ATTENTION' ? 'attention' : ''}>{status}</small></div>)}<div className="data-foot"><span>EST. REMEDIATION</span><b>₹4.2L – ₹6.1L</b></div></div>
          <div className="image-caption"><span>PROPERTY / PUNE, INDIA</span><span>ANALYSIS 06.26</span></div>
        </div>
      </section>

      <section className="entry-section" id="analyze"><div><Label>START WITH A PROPERTY / 02</Label><h2>Bring any property<br /><span>into focus.</span></h2><p>Paste a listing, enter an address, or upload the documents you already have. We&apos;ll build the intelligence layer.</p></div><div className="property-entry"><div className="entry-tabs"><span className="active">Property URL</span><span>Address</span><span>Documents</span></div><div className="entry-input"><Search size={18} /><input value={address} onChange={e => setAddress(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && address.trim()) router.push(`/properties/new?source=${encodeURIComponent(address.trim())}`) }} placeholder="Paste property URL or enter address" aria-label="Property URL or address" /><button aria-label="Analyze property" onClick={() => router.push(address.trim() ? `/properties/new?source=${encodeURIComponent(address.trim())}` : '/properties/new')}><ArrowUpRight size={18} /></button></div><div className="entry-meta"><span><ShieldCheck size={14} /> Your data stays private</span><span>↵ to start</span></div></div></section>

      <div className="trust-strip"><span>BUILT AROUND WHAT MATTERS</span>{['Independent inspection', 'Evidence-linked findings', 'Human professional review', 'Transparent estimates', 'Secure property data'].map((item) => <span key={item}><Check size={13} />{item}</span>)}</div>

      <section className="intelligence-section" id="intelligence"><motion.div {...reveal}><SectionIntro eyebrow="PROPERTY INTELLIGENCE / 03" title={<>Your property,<br /><span>understood.</span></>}><p>Not more data. A clearer picture of what the data means.</p></SectionIntro></motion.div><motion.div className="intel-interface" {...reveal}><span className="v0-sample-tag">SAMPLE DATA</span><div className="interface-top"><span>PROPERTY HEALTH REPORT <b>/</b> 24—06—2026</span><span>PI—02481 <Circle size={7} fill="currentColor" /></span></div><div className="intel-main"><div className="health-score"><span>SYSTEMS ASSESSED · SAMPLE</span><strong>5/6</strong><small>Documents limited</small><div className="score-ring"><div /></div></div><div className="intel-metrics">{[['Structure', '0', 'Assessed'], ['Electrical', '1', 'Assessed'], ['Plumbing', '1', 'Assessed'], ['Interior', '0', 'Assessed'], ['Exterior', '1', 'Assessed'], ['Documents', '2', 'Limited']].map(([n, v, s]) => <div className="intel-row" key={n}><span>{n}</span><b>{v}</b><small>{s}</small><i><span style={{ width: `${v}%` }} /></i></div>)}</div><div className="finding"><Label>ACTIVE FINDING</Label><h3>Possible moisture intrusion</h3><span className="status-pill">MEDIUM CONCERN</span><p>6 supporting evidence items</p><a href="#evidence">View evidence <ArrowUpRight size={14} /></a></div></div><div className="interface-bottom"><span><Crosshair size={13} /> Evidence-linked</span><span><FileText size={13} /> 36 pages analyzed</span><span>v2.4 intelligence engine</span></div></motion.div></section>

      <section className="evidence-section" id="evidence"><motion.div className="evidence-copy" {...reveal}><SectionIntro eyebrow="CLAIM → EVIDENCE → CONFIDENCE / 04" title={<>Every important claim<br /><span>should have evidence.</span></>}><p>Trace every insight back to the document, image, or professional observation that supports it.</p><a className="text-link" href="#passport">Explore the evidence layer <ArrowUpRight size={15} /></a></SectionIntro></motion.div><motion.div className="evidence-visual" {...reveal}><span className="v0-sample-tag v0-sample-tag--overlay">SAMPLE DATA</span><Image src="/property-hero.webp" alt="Property evidence view" width={1376} height={768} sizes="(min-width: 1024px) 50vw, 100vw" /><div className="evidence-marker marker-one"><Crosshair size={20} /><span>FINDING 04<br /><b>MOISTURE INDICATOR</b></span></div><div className="evidence-marker marker-two"><Crosshair size={20} /><span>FINDING 08<br /><b>ELECTRICAL AGE</b></span></div><div className="evidence-detail"><Label>FINDING 04 / 06 EVIDENCE ITEMS</Label><h3>Possible moisture intrusion</h3><p>Confidence <b>Medium</b></p><div className="detail-line"><span>Inspection image 04.12</span><span>Inspector observed</span></div><div className="detail-line"><span>Contractor note 02.03</span><span>Document on record</span></div></div></motion.div></section>

      <section className="report-section"><motion.div {...reveal}><SectionIntro eyebrow="THE PROPERTY HEALTH REPORT / 05" title={<>From property data<br /><span>to property intelligence.</span></>} /></motion.div><motion.div className="report-paper" {...reveal}><span className="v0-sample-tag v0-sample-tag--overlay">SAMPLE DATA</span><div className="report-side"><span>PI / 02481</span><span>PROPERTY<br />HEALTH<br />REPORT</span><span>06—2026<br />PUNE, IN</span></div><div className="report-body"><div className="report-heading"><div><Label>EXECUTIVE SUMMARY</Label><h3>Systems assessed</h3></div><strong>5<small>/6</small></strong></div><div className="report-chart"><div className="chart-bars">{[48, 72, 55, 86, 68, 92, 78, 84, 66, 88, 74, 96].map((height, i) => <span key={i} style={{ height: `${height}%` }} />)}</div><div><Label>HEALTH TREND</Label><p>Stable with attention required across 3 areas.</p></div></div><div className="report-columns"><div><Label>CRITICAL FINDINGS</Label><p>03 <small>requiring attention</small></p></div><div><Label>EVIDENCE ITEMS</Label><p>36 <small>reviewed</small></p></div><div><Label>REMEDIATION</Label><p>₹5.2L <small>estimated</small></p></div></div></div></motion.div></section>

      <section className="cost-section"><motion.div {...reveal}><SectionIntro eyebrow="COST INTELLIGENCE / 06" title={<>Know what the property<br /><span>could really cost.</span></>}><p>See beyond the asking price. Model the first repair, the next renovation, and the cost of ownership.</p></SectionIntro></motion.div><motion.div className="cost-visual" {...reveal}><span className="v0-sample-tag">SAMPLE DATA</span><div className="cost-total"><Label>ESTIMATED FIVE-YEAR OWNERSHIP</Label><strong>₹96.4L</strong><span>+17% above asking price</span></div><div className="cost-rows">{[['Property price', '₹82L', '85%'], ['Immediate repairs', '₹5.2L', '23%'], ['Renovation potential', '₹3.8L', '17%'], ['Ownership buffer', '₹5.4L', '24%']].map(([n, v, w]) => <div className="cost-row" key={n}><div><span>{n}</span><b>{v}</b></div><i><span style={{ width: w }} /></i></div>)}</div></motion.div></section>

      <section className="negotiation-section"><motion.div className="negotiation-copy" {...reveal}><SectionIntro eyebrow="DECISION SUPPORT / 07" title={<>Turn information<br /><span>into leverage.</span></>}><p>When you can see the full picture, you can make a better offer.</p></SectionIntro><a className="text-link" href="#buyers">See how buyers use Property Intelligence <ArrowUpRight size={15} /></a></motion.div><motion.div className="negotiation-board" {...reveal}><span className="v0-sample-tag">SAMPLE DATA</span><div className="board-top"><Label>OFFER ANALYSIS / DECISION SUPPORT</Label><span>MEDIUM CONFIDENCE</span></div><div className="offer-range"><span>₹79L</span><div><i /><i /><i /><i /><i /><b /><em /></div><span>₹85L</span></div><div className="offer-labels"><span>Suggested range</span><span>Comparable evidence</span><span>Asking price</span></div><div className="board-grid">{[['PROPERTY CONDITION', 'MEDIUM—HIGH'], ['EST. REMEDIATION', '₹5.5L—₹7L'], ['COMPARABLE EVIDENCE', '₹80—84L']].map(([n, v]) => <div key={n}><Label>{n}</Label><strong>{v}</strong></div>)}</div></motion.div></section>

      <section className="passport-section" id="passport"><motion.div {...reveal}><SectionIntro eyebrow="PROPERTY PASSPORT / 08" title={<>A property<br /><span>that remembers.</span></>}><p>A living record of what has happened, what is true, and what could happen next.</p></SectionIntro></motion.div><span className="v0-sample-tag">SAMPLE DATA</span><motion.div className="timeline" {...reveal}>{[['2018', 'Property built', 'Original construction'], ['2021', 'Kitchen renovation', 'Documented improvement'], ['2023', 'Waterproofing', 'Contractor record'], ['2025', 'Electrical upgrade', 'Documented'], ['2026', 'Independent inspection', '36 findings'], ['2026', 'Property Health Report', 'Intelligence created']].map(([year, title, desc], i) => <div className={`timeline-event ${i === 5 ? 'current' : ''}`} key={`${year}-${title}`}><span className="timeline-dot" /><span className="timeline-year">{year}</span><h3>{title}</h3><p>{desc}</p></div>)}</motion.div></section>

      <section className="transform-section"><motion.div {...reveal}><SectionIntro eyebrow="POSSIBILITY ENGINE / 09" title={<>See what<br /><span>it could become.</span></>}><p>Understand the opportunity hiding inside the current state.</p></SectionIntro></motion.div><motion.div className="transform-visual" {...reveal}><span className="v0-sample-tag v0-sample-tag--overlay">SAMPLE DATA</span><Image src="/property-hero.webp" width={1376} height={768} sizes="(min-width: 1024px) 50vw, 100vw" alt="Property transformation preview" style={{ clipPath: `inset(0 0 0 ${slider}%)` }} /><div className="transform-under"><span>Current property</span><span>Potential property</span></div><input type="range" min="15" max="85" value={slider} onChange={e => setSlider(Number(e.target.value))} aria-label="Compare current and potential property" /><div className="slider-handle" aria-hidden="true" style={{ left: `${slider}%` }}><MoveHorizontal size={16} /></div><div className="transform-info"><span>ESTIMATED RENOVATION <b>₹3.2L—₹4.8L</b></span><span>TIMELINE <b>4—6 WEEKS</b></span></div></motion.div></section>

      <section className="ai-section"><motion.div {...reveal}><SectionIntro eyebrow="INTELLIGENCE, NOT JUST INFORMATION / 10" title={<>The right answer<br /><span>starts with context.</span></>}><p>Ask the property a question. Get an answer grounded in its evidence.</p></SectionIntro></motion.div><motion.div className="ai-interface" {...reveal}><div className="ai-header"><Sparkles size={16} /> PROPERTY INTELLIGENCE / CONTEXTUAL AI <span className="v0-sample-tag v0-sample-tag--inline">SAMPLE DATA</span></div><div className="conversation"><div className="user-message"><Label>YOU</Label><p>Is this property worth buying?</p></div><div className="ai-message"><div className="ai-avatar">PI</div><div><Label>PROPERTY INTELLIGENCE</Label><p>Based on the available evidence, there are three issues you should investigate before making an offer.</p><ol><li>Electrical system <span>Medium concern</span></li><li>Moisture indicators <span>Medium concern</span></li><li>Renovation cost <span>₹4.2L—₹6.1L</span></li></ol><div className="ai-evidence"><span><Check size={12} /> 12 inspection findings</span><span><Check size={12} /> 8 supporting documents</span></div></div></div></div><div className="ai-input">Ask about this property <ArrowUpRight size={16} /></div></motion.div></section>

      <section className="audiences-section" id="buyers"><div className="audience"><Label>FOR BUYERS / 11</Label><h2>Buy with<br /><span>more confidence.</span></h2><div className="audience-steps">{['Understand', 'Inspect', 'Compare', 'Calculate', 'Decide'].map((x, i) => <span key={x}><b>0{i + 1}</b>{x}</span>)}</div><a className="button button-outline" href="#analyze">Analyze a property <ArrowUpRight size={15} /></a></div><div className="audience seller" id="for-sellers"><Label>FOR SELLERS / 12</Label><h2>Make your property<br /><span>easier to trust.</span></h2><div className="seller-flow">{['Inspection', 'Property Health Report', 'Property Passport', 'Documented improvements', 'Buyer confidence'].map((x, i) => <span key={x}>{x}{i < 4 && <ChevronRight size={15} />}</span>)}</div><a className="button button-outline" href="#analyze">Prepare my property <ArrowUpRight size={15} /></a></div></section>

      <section className="lifecycle-section" id="how-it-works"><div className="lifecycle-stage"><Label>THE PROPERTY LIFECYCLE / 13</Label><h2>One property.<br /><span>Every possibility.</span></h2><div className="lifecycle-window"><div className="lifecycle">{['Discover', 'Inspect', 'Understand', 'Decide', 'Transform', 'Manage', 'Verify'].map((x, i) => <div key={x}><span>0{i + 1}</span><strong>{x}</strong>{i < 6 && <ArrowDownRight size={17} />}</div>)}</div></div><a className="next-link" href="#get-started">Next: get started <ArrowDownRight size={15} /></a></div></section>

      <section className="final-cta" id="get-started"><div><Label>PROPERTY INTELLIGENCE PLATFORM</Label><WordFill lines={[{ text: 'Before you buy' }, { text: 'the property,' }, { text: 'understand', muted: true }, { text: 'the property.', muted: true }]} /></div><div className="final-actions"><a className="button button-light" href="#analyze">Get a property report <ArrowUpRight size={16} /></a><a className="text-link" href="#intelligence">Explore Property Intelligence <ArrowUpRight size={15} /></a></div></section>
      <footer><a className="brand" href="#top"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></a><div className="footer-links"><div><Label>PRODUCT</Label><a href="#buyers">For buyers</a><a href="#for-sellers">For sellers</a><a href="#intelligence">Services</a></div><div><Label>EXPLORE</Label><a href="#resources">Resources</a><a href="#passport">Property Passport</a><a href="#evidence">Evidence layer</a>{STUDIO_URL && <a href={STUDIO_URL}>Design Studio</a>}</div><div><Label>COMPANY</Label><a href="#about">About</a><a href="#contact">Contact</a><a href="#privacy">Privacy</a></div></div><div className="footer-bottom"><span>© 2026 Property Intelligence Platform</span><span>FROM PROPERTY TO POSSIBILITY <ArrowUpRight size={13} /></span></div></footer>
    </main>
  )
}
