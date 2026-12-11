'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { AssistantAnswer, PropertyWorkspace } from '@pi/domain/property'
import { AlertTriangle, ArrowUpRight, CheckCircle2, FileText, Send, ShieldCheck, Sparkles, UserRound, X } from 'lucide-react'
import { useCustomer } from '@/lib/auth'
import { customerApi, errorText } from '@/lib/api'
import { SideDrawer } from './motion/side-drawer'
import { Skeleton } from './motion/skeleton'
import { StreamingText } from './motion/streaming-text'
import { SampleTag, TopBar, WithWorkspace } from './property-shell'
import { answerStateText, bandWord } from './property-labels'

type Answer = AssistantAnswer & { isSample: boolean }
type Message = { role: 'user'; text: string } | { role: 'assistant'; answer: Answer }

function Label({ children }: { children: string }) { return <span className="pa-label">{children}</span> }

export function PropertyAssistant({ id }: { id: string }) {
  return <WithWorkspace id={id} active="Assistant">{(w) => <AssistantView w={w} />}</WithWorkspace>
}

function AssistantView({ w }: { w: PropertyWorkspace }) {
  const { signedIn } = useCustomer()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refs, setRefs] = useState<Answer | null>(null)
  const prepared = w.records.assistant
  const assessed = w.report.systems.filter((s) => s.coverage === 'ASSESSED').length

  async function ask(question: string) {
    setError(null)
    setMessages((m) => [...m, { role: 'user', text: question }])
    setLoading(true)
    try {
      // Signed in: the API answers (prepared sample answers, or the configured model, logged and marked as needing review).
      // Signed out: only the prepared answers of the sample property are available.
      const local = prepared.find((a) => a.question.toLowerCase() === question.toLowerCase())
      const answer: Answer | null = signedIn ? await customerApi.ask(w.property.id, question) : local ? { ...local, isSample: w.isSample } : null
      if (!answer) throw new Error('Sign in to ask your own questions. Without signing in, choose one of the suggested questions.')
      setMessages((m) => [...m, { role: 'assistant', answer }])
    } catch (e) {
      setError(e instanceof Error && !('status' in e) ? e.message : errorText(e))
    } finally {
      setLoading(false)
    }
  }
  const submit = () => { const q = input.trim(); if (!q || loading) return; setInput(''); void ask(q) }

  return (
    <main className="pa-shell">
      <TopBar id={w.property.id} active="Assistant" />
      <div className="pa-layout">
        <aside className="pa-context">
          <Label>SELECTED PROPERTY</Label>
          <h1>{w.property.title}</h1>
          <p>{w.property.location}</p>
          <span className="pi-status"><span /> Report issued {w.report.issuedAt}</span>
          <SampleTag show={w.isSample} />
          <div className="pa-context-card"><div><ShieldCheck /><span>{assessed} / {w.report.systems.length} assessed</span></div><strong>{w.report.decisionSignal}</strong><small>{w.report.evidenceCount} evidence items · {bandWord[w.report.confidence.band]} confidence</small></div>
          <div className="pa-context-links"><Label>ASSISTANT CAN SEE</Label><span><CheckCircle2 /> This property&apos;s findings</span><span><CheckCircle2 /> Its evidence and documents</span><span><CheckCircle2 /> Its cost estimates</span></div>
          <Link className="pa-back-link" href={`/property/${encodeURIComponent(w.property.id)}/intelligence`}><ArrowUpRight /> Return to intelligence</Link>
        </aside>
        <section className="pa-content">
          <div className="pa-heading"><div><Label>PROPERTY ASSISTANT</Label><h2>Ask the property<br />a better question.</h2><p>Answers use only this property&apos;s record and say how sure they are. AI answers are not professional advice.</p></div><div className="pa-heading-badge"><Sparkles /><span>Context<br /><b>{w.property.id}</b></span></div></div>
          <div className="pa-conversation" aria-live="polite">
            {messages.length === 0 && <div className="pa-empty"><div className="pa-spark"><Sparkles /></div><h3>Where should we begin?</h3><p>Choose a question{signedIn ? ' or ask your own' : ''}.</p><div className="pa-prompt-grid">{prepared.map((a) => <button key={a.question} onClick={() => void ask(a.question)}>{a.question}<ArrowUpRight /></button>)}</div></div>}
            {messages.map((m, i) => m.role === 'user' ? <div className="pa-message pa-user" key={i}><span><UserRound /></span><p>{m.text}</p></div> : <div className="pa-message pa-assistant" key={i}><span className="pa-assistant-icon"><Sparkles /></span><div className="pa-answer"><div className="pa-answer-top"><Label>{m.answer.isSample ? 'PREPARED SAMPLE ANSWER' : 'AI-GENERATED ANSWER'}</Label><span>{bandWord[m.answer.confidence.band]} confidence · {answerStateText[m.answer.state]}</span></div><h3>{m.answer.headline}</h3><p><StreamingText text={m.answer.body} /></p><div className="pa-answer-cards"><article className="pa-answer-card pa-evidence"><Label>CONFIDENCE BASIS</Label><p>{m.answer.confidence.basis}</p></article>{m.answer.needsProfessionalReview && <article className="pa-answer-card pa-professional-review-required"><Label>PROFESSIONAL REVIEW REQUIRED</Label><p>Check this with a qualified professional before relying on it.</p></article>}</div>{m.answer.citations.length > 0 && <button className="pa-reference-button" onClick={() => setRefs(m.answer)}><FileText /> {m.answer.citations.length} source{m.answer.citations.length === 1 ? '' : 's'} <ArrowUpRight /></button>}</div></div>)}
            {loading && <div className="pa-message pa-assistant"><span className="pa-assistant-icon"><Sparkles /></span><div className="pa-skeleton-answer" role="status"><span className="sr-only">Reviewing the property record</span><Skeleton className="motion-sk-line" /><Skeleton className="motion-sk-line" /><Skeleton className="motion-sk-line short" /></div></div>}
            {error && <div className="pa-error" role="alert"><AlertTriangle /><div><strong>No answer.</strong><span>{error}</span></div></div>}
          </div>
          {signedIn ? <div className="pa-composer"><textarea aria-label="Ask a question about this property" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }} placeholder="Ask about this property…" rows={1} maxLength={500} /><button onClick={submit} disabled={!input.trim() || loading} aria-label="Send question"><Send /></button><small>AI answers can be wrong · Verify important decisions with qualified professionals.</small></div> : <p className="pa-signed-out">Sign in to ask your own questions about your properties.</p>}
        </section>
      </div>
      <SideDrawer open={refs !== null} onClose={() => setRefs(null)} backdropClassName="pa-reference-backdrop" panelClassName="pa-reference-drawer" label="Supporting evidence">{refs && <><button className="pa-close" onClick={() => setRefs(null)} aria-label="Close sources"><X /></button><Label>SUPPORTING EVIDENCE</Label><h2>Why this answer?</h2><p>The sources the answer cites from this property&apos;s record.</p>{refs.citations.map((c) => <Link className="pa-ref-item" key={c.id} href={c.findingId ? `/property/${encodeURIComponent(w.property.id)}/report#${c.findingId}` : `/property/${encodeURIComponent(w.property.id)}/evidence`}><FileText /><div><strong>{c.id}</strong><span>{c.label}</span></div><ArrowUpRight /></Link>)}</>}</SideDrawer>
    </main>
  )
}
