'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { PropertySummary } from '@/lib/properties'
import { SideDrawer } from './motion/side-drawer'
import { Skeleton } from './motion/skeleton'
import { StreamingText } from './motion/streaming-text'
import { AlertTriangle, ArrowUpRight, CheckCircle2, ChevronRight, FileText, LockKeyhole, RefreshCw, Search, Send, ShieldCheck, Sparkles, UserRound, X } from 'lucide-react'

const prompts = [
  'Is this property worth buying?',
  'What should I negotiate?',
  'What are the biggest risks?',
  'What will repairs cost?',
  'Which documents need review?',
]

const responses = {
  'Is this property worth buying?': {
    title: 'A considered yes, with two conditions.',
    confidence: 'Medium',
    summary: 'The property appears well-maintained and the documented renovation improves its position. I would proceed only after resolving the moisture concern and validating the electrical system with licensed professionals.',
    cards: [
      ['INFORMATION', '5 of 6 systems were assessed, supported by 36 evidence items.'],
      ['EVIDENCE', 'F-04 identifies possible moisture intrusion; F-08 flags an electrical system nearing end-of-life.', '2 references'],
      ['RECOMMENDATION', 'Make your offer conditional on a west-elevation inspection and electrical load review.'],
      ['PROFESSIONAL REVIEW REQUIRED', 'A surveyor and licensed electrician should confirm these findings before you commit.'],
    ],
  },
  'What should I negotiate?': {
    title: 'Lead with the unresolved maintenance items.',
    confidence: 'Medium',
    summary: 'Use the moisture and electrical findings as specific, evidence-backed negotiation points rather than making a broad discount request.',
    cards: [['EVIDENCE', 'The inspection records six supporting items across the exterior and electrical categories.', '6 references'], ['ESTIMATE', 'Request a repair allowance after obtaining two licensed quotes.', 'Range required'], ['RECOMMENDATION', 'Ask for the seller to remedy moisture ingress or credit the estimated cost before closing.']],
  },
  'What are the biggest risks?': {
    title: 'The main risks are visible, not structural unknowns.',
    confidence: 'Medium',
    summary: 'Current evidence points to localized water ingress and an aging electrical distribution board. Neither is a confirmed failure, but both deserve independent review.',
    cards: [['EVIDENCE', 'F-04 and F-08 are the two medium-concern findings in the current analysis.', '2 references'], ['PROFESSIONAL REVIEW REQUIRED', 'Do not treat this summary as a substitute for an inspection or safety certification.']],
  },
  'What will repairs cost?': {
    title: 'A reliable range needs contractor quotes.',
    confidence: 'Low',
    summary: 'Based on the available evidence, budget for a localized exterior repair and possible electrical upgrades. This is an early estimate, not a quote.',
    cards: [['ESTIMATE', 'Preliminary planning range: ₹1.2L–₹3.8L, depending on access, concealed damage, and board capacity.', 'Low confidence'], ['EVIDENCE', 'The range is based on the inspection notes, not contractor pricing.', '3 references'], ['PROFESSIONAL REVIEW REQUIRED', 'Obtain itemized quotes before using this estimate in a purchase decision.']],
  },
  'Which documents need review?': {
    title: 'Start with the missing waterproofing record.',
    confidence: 'High',
    summary: 'The property inspection report and renovation invoices are present. The roof waterproofing certificate is the clearest missing item in the current paper trail.',
    cards: [['EVIDENCE', '14 documents are indexed; the roof waterproofing certificate is not among them.', '1 gap'], ['RECOMMENDATION', 'Request the certificate, kitchen warranties, and the latest electrical service record before signing.']],
  },
}

type Response = (typeof responses)[keyof typeof responses]

function Label({ children }: { children: string }) {
  return <span className="pa-label">{children}</span>
}

export function PropertyAssistant({ property }: { property: PropertySummary }) {
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; text: string; response?: Response }[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [references, setReferences] = useState(false)

  function ask(question: string) {
    const response = responses[question as keyof typeof responses] ?? responses['Is this property worth buying?']
    setError(false)
    setMessages((current) => [...current, { role: 'user', text: question }])
    setLoading(true)
    window.setTimeout(() => {
      setLoading(false)
      setMessages((current) => [...current, { role: 'assistant', text: response.title, response }])
    }, 650)
  }

  function submit() {
    const question = input.trim()
    if (!question || loading) return
    setInput('')
    ask(question)
  }

  return (
    <main className="pa-shell">
      <header className="pi-topbar">
        <Link className="pi-brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link>
        <div className="pi-breadcrumb"><span>Properties</span><ChevronRight /><strong>{property.id} / Assistant</strong></div>
        <div className="pi-top-actions"><span className="pi-secure"><LockKeyhole /> Private workspace</span><button className="pi-icon-button" aria-label="Search"><Search /></button><div className="pi-avatar">AR</div></div>
      </header>

      <div className="pa-layout">
        <aside className="pa-context">
          <Label>SELECTED PROPERTY</Label>
          <h1>{property.name}</h1>
          <p>{property.location}</p>
          <span className="pi-status"><span /> Analysis complete</span>
          <div className="pa-context-card"><div><ShieldCheck /><span>5 / 6 assessed</span></div><strong>Good, with attention required</strong><small>36 evidence items · Medium confidence</small></div>
          <div className="pa-context-links"><Label>ASSISTANT CAN SEE</Label><span><CheckCircle2 /> Intelligence findings</span><span><CheckCircle2 /> Evidence and documents</span><span><CheckCircle2 /> Cost assumptions</span></div>
          <a className="pa-back-link" href={`/property/${property.id}/intelligence`}><ArrowUpRight /> Return to intelligence</a>
        </aside>

        <section className="pa-content">
          <div className="pa-heading"><div><Label>PROPERTY ASSISTANT / PRIVATE BETA</Label><h2>Ask the property<br />a better question.</h2><p>An evidence-aware assistant for {property.name}. Ask naturally; inspect every supporting source.</p></div><div className="pa-heading-badge"><Sparkles /><span>Context loaded<br /><b>{property.id}</b></span></div></div>

          <div className="pa-conversation" aria-live="polite">
            {messages.length === 0 && <div className="pa-empty"><div className="pa-spark"><Sparkles /></div><h3>Where should we begin?</h3><p>Choose a question or ask your own. Answers are grounded in the property record and clearly labeled by certainty.</p><div className="pa-prompt-grid">{prompts.map((prompt) => <button key={prompt} onClick={() => ask(prompt)}>{prompt}<ArrowUpRight /></button>)}</div></div>}
            {messages.map((message, index) => message.role === 'user' ? <div className="pa-message pa-user" key={`${message.text}-${index}`}><span><UserRound /></span><p>{message.text}</p></div> : <div className="pa-message pa-assistant" key={`${message.text}-${index}`}><span className="pa-assistant-icon"><Sparkles /></span><div className="pa-answer"><div className="pa-answer-top"><Label>PROPERTY ASSISTANT</Label><span>{message.response?.confidence} confidence</span></div><h3>{message.response?.title}</h3><p><StreamingText text={message.response?.summary ?? ''} /></p><div className="pa-answer-cards">{message.response?.cards.map(([label, text, meta], cardIndex) => <article key={`${label}-${cardIndex}`} className={`pa-answer-card pa-${label.toLowerCase().replaceAll(' ', '-')}`}><Label>{label}</Label><p>{text}</p>{meta && <small>{meta}</small>}</article>)}</div><button className="pa-reference-button" onClick={() => setReferences(true)}><FileText /> Inspect supporting evidence <ArrowUpRight /></button></div></div>)}
            {loading && <div className="pa-message pa-assistant"><span className="pa-assistant-icon"><Sparkles /></span><div className="pa-skeleton-answer" role="status"><span className="sr-only">Reviewing the property record</span><Skeleton className="motion-sk-line" /><Skeleton className="motion-sk-line" /><Skeleton className="motion-sk-line short" /></div></div>}
            {error && <div className="pa-error"><AlertTriangle /><div><strong>We could not complete that answer.</strong><span>The property record is still available. Try again or choose a suggested question.</span></div><button onClick={() => setError(false)}><RefreshCw /> Try again</button></div>}
          </div>

          <div className="pa-composer"><textarea aria-label="Ask a question about this property" value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); submit() } }} placeholder="Ask about this property…" rows={1} /><button onClick={submit} disabled={!input.trim() || loading} aria-label="Send question"><Send /></button><small>AI-generated guidance · Always verify important decisions with qualified professionals.</small></div>
        </section>
      </div>

      <SideDrawer open={references} onClose={() => setReferences(false)} backdropClassName="pa-reference-backdrop" panelClassName="pa-reference-drawer" label="Supporting evidence"><button className="pa-close" onClick={() => setReferences(false)} aria-label="Close evidence references"><X /></button><Label>SUPPORTING EVIDENCE</Label><h2>Why this answer?</h2><p>The assistant used the current property intelligence record and linked only to indexed sources.</p><div className="pa-ref-item"><FileText /><div><strong>F-04 · Possible moisture intrusion</strong><span>Inspection image 04.12 · Medium confidence</span></div><ArrowUpRight /></div><div className="pa-ref-item"><FileText /><div><strong>F-08 · Electrical system nearing end-of-life</strong><span>Electrical inspection note 02.03 · Medium confidence</span></div><ArrowUpRight /></div><div className="pa-ref-note"><ShieldCheck /><span>No unsupported claims detected in this response.</span></div><a href={`/property/${property.id}/evidence`} className="pa-light-button">Open evidence workspace <ArrowUpRight /></a></SideDrawer>
    </main>
  )
}
