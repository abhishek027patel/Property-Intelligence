'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { comparisonRows, compareProblem, NOT_AVAILABLE } from '@pi/domain/customer-views'
import { ArrowLeft, Plus, X } from 'lucide-react'
import { CUSTOMER_ACCOUNTS } from '@/lib/config'
import { customerAuth } from '@/lib/auth'
import { useMyReports } from '@/lib/data'

const MISSING = new Set([NOT_AVAILABLE, 'Not provided'])
const tones = ['sage', 'blue', 'attention', 'violet']

/** Compare 2–4 delivered reports (SSOT 131.15). Missing values are said, never scored as zero; no star ratings or verdicts. */
export function PropertyCompare() {
  const { signedIn, workspaces, error, loading } = useMyReports()
  const [selected, setSelected] = useState<string[]>([])
  const [showPicker, setShowPicker] = useState(false)
  useEffect(() => { if (selected.length === 0 && workspaces.length >= 2) setSelected(workspaces.slice(0, Math.min(3, workspaces.length)).map((w) => w.property.id)) }, [workspaces, selected.length])
  const chosen = useMemo(() => selected.map((id) => workspaces.find((w) => w.property.id === id)).filter((w) => w !== undefined), [selected, workspaces])
  const rows = useMemo(() => comparisonRows(chosen), [chosen])
  const problem = compareProblem(chosen.length)
  const add = (id: string) => { if (selected.length < 4 && !selected.includes(id)) setSelected([...selected, id]); setShowPicker(false) }
  return <main className="workspace-shell compare-workspace"><header className="workspace-header"><Link className="workspace-brand" href="/dashboard"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link><Link className="workspace-back" href="/dashboard"><ArrowLeft size={14} /> Back to dashboard</Link></header><section className="compare-content"><div className="compare-heading"><div><span className="dashboard-kicker">PROPERTY WORKSPACE / COMPARE</span><h1>See the trade-offs<br /><em>before they become decisions.</em></h1><p>Two to four properties with a delivered report, side by side. Only what the reports support; anything missing says so.</p></div></div>
    {!signedIn && <div className="v0-empty"><strong>Sign in to compare your properties.</strong>{CUSTOMER_ACCOUNTS ? <button className="quiet-action" onClick={() => void customerAuth.signIn('/compare')}>Sign in</button> : 'Accounts are not open yet.'}</div>}
    {error && <p className="v0-alert" role="alert">{error}</p>}
    {signedIn && loading && <p className="dashboard-loading" role="status">Loading your reports…</p>}
    {signedIn && !loading && workspaces.length < 2 && <div className="v0-empty"><strong>Comparison needs two delivered reports.</strong>You have {workspaces.length === 0 ? 'none yet' : 'one'}. <Link href="/properties/new">Add another property</Link>.</div>}
    {workspaces.length >= 2 && <><div className="compare-toolbar"><span>{chosen.length} of 4 properties selected{problem ? ` · ${problem}` : ''}</span><div><button className="compare-add" disabled={selected.length >= 4} onClick={() => setShowPicker(!showPicker)} aria-expanded={showPicker}><Plus size={15} /> Add property</button>{showPicker && <div className="property-picker">{workspaces.filter((w) => !selected.includes(w.property.id)).map((w) => <button key={w.property.id} onClick={() => add(w.property.id)}><strong>{w.property.title}</strong><span>{w.property.id} · {w.property.location}</span></button>)}</div>}</div></div>
    {!problem && <div className="compare-table-wrap" role="region" aria-label="Comparison" tabIndex={0}><div className="compare-table"><div className="compare-label-column"><div className="compare-label-spacer" />{rows.map((r) => <div className="compare-row-label" key={r.label}>{r.label}{r.note && <small className="compare-note">{r.note}</small>}</div>)}</div>{chosen.map((w, i) => <div className={`compare-property-column ${tones[i % tones.length]}`} key={w.property.id}><div className="compare-property-head"><div className="compare-thumb" /><button aria-label={`Remove ${w.property.title}`} disabled={selected.length <= 2} onClick={() => setSelected(selected.filter((id) => id !== w.property.id))}><X size={13} /></button><small>{w.property.id}</small><h2><Link href={`/property/${encodeURIComponent(w.property.id)}/report`}>{w.property.title}</Link></h2><p>{w.property.location}</p></div>{rows.map((r) => <div className={`compare-value${MISSING.has(r.values[i] ?? '') ? ' is-missing' : ''}`} key={r.label}>{r.values[i]}</div>)}</div>)}</div></div>}</>}
    <div className="compare-footer"><span>Comparisons are directional, not a substitute for professional inspection or legal review.</span></div></section></main>
}
