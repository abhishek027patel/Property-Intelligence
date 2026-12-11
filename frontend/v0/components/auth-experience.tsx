'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { CaseKind, SupportCase } from '@pi/domain/support'
import type { ConsentPurpose } from '@pi/domain/privacy'
import { formatDateTime } from '@pi/domain/format'
import { ArrowLeft, ArrowRight, LockKeyhole } from 'lucide-react'
import { CUSTOMER_ACCOUNTS, OIDC_ISSUER } from '@/lib/config'
import { customerAuth, initials, useCustomer } from '@/lib/auth'
import { customerApi, errorText, type MyPrivacy } from '@/lib/api'

type AuthKind = 'login' | 'signup' | 'forgot'

function Brand() {
  return <Link href="/" className="auth-brand"><span className="auth-mark"><i /></span><span>PROPERTY <b>INTELLIGENCE</b></span></Link>
}

function AuthShell({ children, eyebrow }: { children: React.ReactNode; eyebrow: string }) {
  return <main className="auth-shell"><div className="auth-ambient" /><nav className="auth-nav"><Brand /><Link href="/" className="auth-back"><ArrowLeft size={14} /> Back to home</Link></nav><section className="auth-card-wrap"><div className="auth-card"><div className="auth-card-head"><span className="auth-eyebrow">{eyebrow}</span><span className="auth-lock"><LockKeyhole size={13} /> SECURE SIGN-IN</span></div>{children}</div></section><footer className="auth-footer">Property Intelligence <span>Built for better property decisions.</span></footer></main>
}

const copy: Record<AuthKind, { title: string; text: string; button: string }> = {
  login: { title: 'Welcome back.', text: 'You sign in on our secure sign-in page and come straight back here.', button: 'Continue to sign in' },
  signup: { title: 'Start with clarity.', text: 'Create your account on our secure sign-in page: choose “Register” there. You come straight back here.', button: 'Continue to create an account' },
  forgot: { title: 'Reset your access.', text: 'On the secure sign-in page, choose “Forgot password?” and we email you a reset link.', button: 'Continue to password reset' },
}

/** Sign-in, sign-up and password reset happen on the identity provider's pages (Keycloak, ADR-004); passwords never pass through this app. */
export function AuthPage({ kind }: { kind: AuthKind }) {
  const { signedIn } = useCustomer()
  const c = copy[kind]
  return <AuthShell eyebrow={kind === 'forgot' ? 'ACCOUNT RECOVERY' : 'YOUR PROPERTY SPACE'}>
    <div className="auth-title"><h1>{signedIn ? 'You are signed in.' : c.title}</h1><p>{signedIn ? 'Go to your properties.' : c.text}</p></div>
    {signedIn ? <Link href="/dashboard" className="auth-primary">Go to your properties <ArrowRight size={15} /></Link>
      : CUSTOMER_ACCOUNTS ? <button className="auth-primary" onClick={() => void customerAuth.signIn('/dashboard')}>{c.button} <ArrowRight size={15} /></button>
      : <p className="auth-switch">Accounts are not open yet. <Link href="/property/PI-IND-2026-000184/intelligence">See a sample report</Link>.</p>}
    {!signedIn && kind !== 'forgot' && <p className="auth-switch">{kind === 'login' ? 'New here?' : 'Already have an account?'} <Link href={kind === 'login' ? '/signup' : '/login'}>{kind === 'login' ? 'Create an account' : 'Sign in'}</Link></p>}
  </AuthShell>
}

function SignInPrompt() {
  return <div className="account-panel"><div className="profile-info"><h2>Sign in to manage your account</h2><p>Your profile, privacy choices and help requests.</p></div>{CUSTOMER_ACCOUNTS && <button className="account-button" onClick={() => void customerAuth.signIn()}>Sign in</button>}</div>
}

export function ProfilePage() {
  const { signedIn, name, email } = useCustomer()
  return <AccountShell active="Profile"><div className="account-heading"><span className="auth-eyebrow">ACCOUNT / PROFILE</span><h1>Your profile.</h1><p>Name and email come from your sign-in account. Bookings keep the details you gave at the time.</p></div>
    {!signedIn ? <SignInPrompt /> : <><div className="account-panel"><div className="profile-avatar">{initials(name)}</div><div className="profile-info"><h2>{name || 'Not set'}</h2><p>{email ?? 'No email on the account'}</p></div><button className="account-button" onClick={() => void customerAuth.signOut()}>Sign out</button></div>
      <div className="account-grid"><InfoBlock title="Personal details" rows={[['Full name', name || 'Not set'], ['Email', email ?? 'Not set']]} /><InfoBlock title="Where to change them" rows={[['Name, email, password', 'Security tab'], ['Consents and your data', 'Privacy tab']]} /></div></>}
  </AccountShell>
}

function InfoBlock({ title, rows }: { title: string; rows: [string, string][] }) { return <div className="info-block"><h2>{title}</h2>{rows.map(([label, value]) => <div className="info-row" key={label}><span>{label}</span><b>{value}</b></div>)}</div> }

const tabs = ['Profile', 'Notifications', 'Privacy', 'Security', 'Help'] as const
export type AccountTab = (typeof tabs)[number]

export function AccountShell({ children, active }: { children: React.ReactNode; active: AccountTab }) { return <main className="account-shell"><nav className="account-nav"><Brand /><Link href="/dashboard" className="auth-back"><ArrowLeft size={14} /> Dashboard</Link></nav><div className="account-layout"><aside className="account-sidebar"><span className="auth-eyebrow">ACCOUNT SETTINGS</span><h1>Make it<br /><em>yours.</em></h1><p>Your profile, privacy, security and help.</p><nav>{tabs.map((link) => <Link className={active === link ? 'active' : ''} aria-current={active === link ? 'page' : undefined} href={link === 'Profile' ? '/profile' : `/settings?tab=${link.toLowerCase()}`} key={link}>{link}<ArrowRight size={13} /></Link>)}</nav></aside><section className="account-content">{children}</section></div></main> }

export function SettingsPage({ active }: { active: Exclude<AccountTab, 'Profile'> }) {
  const { signedIn } = useCustomer()
  const heading = { Notifications: ['What reaches you.', 'The updates we send about your bookings.'], Privacy: ['Your data, your call.', 'Consents, a copy of your data, and account deletion.'], Security: ['Keep your space protected.', 'Password, two-step verification and signed-in devices.'], Help: ['Ask us anything.', 'Questions, complaints and disputes about an inspection.'] }[active]
  return <AccountShell active={active}><div className="account-heading"><span className="auth-eyebrow">ACCOUNT / {active.toUpperCase()}</span><h1>{heading[0]}</h1><p>{heading[1]}</p></div>
    {!signedIn ? <SignInPrompt /> : active === 'Notifications' ? <Notifications /> : active === 'Privacy' ? <Privacy /> : active === 'Security' ? <Security /> : <Help />}
  </AccountShell>
}

function Notifications() {
  return <div className="settings-list"><div className="setting-row"><div><h2>Email about each booking</h2><p>Payment received, inspection scheduled, report ready, cancellations and refunds, when email is switched on for this service. Sent to the address you signed in with.</p></div></div><div className="setting-row"><div><h2>WhatsApp updates</h2><p>Only for bookings where you gave a mobile number and ticked the WhatsApp option. You choose this per booking.</p></div></div><div className="settings-note"><LockKeyhole size={15} /><span>We do not send marketing messages.</span></div></div>
}

function Security() {
  const accountPage = OIDC_ISSUER ? `${OIDC_ISSUER}/account` : null
  return <div className="settings-list"><div className="setting-row"><div><h2>Password, email and two-step verification</h2><p>Managed on the secure account page of our sign-in provider. You can also see and sign out the devices where you are signed in.</p></div>{accountPage && <a className="account-button" href={accountPage} target="_blank" rel="noreferrer">Open account security ↗</a>}</div><div className="setting-row"><div><h2>This device</h2><p>Your session is kept for this browser tab and refreshed while you use the site.</p></div><button className="account-button" onClick={() => void customerAuth.signOut()}>Sign out</button></div></div>
}

function Privacy() {
  const [data, setData] = useState<MyPrivacy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const load = useCallback(() => customerApi.privacy().then(setData).catch((e: unknown) => setError(errorText(e))), [])
  useEffect(() => { void load() }, [load])
  const run = async (task: () => Promise<unknown>) => { setBusy(true); setError(null); try { await task(); await load() } catch (e) { setError(errorText(e)) } finally { setBusy(false) } }
  const download = () => run(async () => { const json = await customerApi.exportData(); const url = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = `my-property-intelligence-data-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url) })
  if (!data) return error ? <p className="v0-alert" role="alert">{error}</p> : <p role="status">Loading…</p>
  const open = data.deletionRequest?.status === 'RECEIVED' ? data.deletionRequest : null
  return <div className="settings-list">
    {error && <p className="v0-alert" role="alert">{error}</p>}
    {!data.policies.reviewedByCounsel && <div className="settings-note"><LockKeyhole size={15} /><span>The terms and privacy notice are drafts pending legal review (version {data.policies.termsVersion}).</span></div>}
    {(Object.keys(data.purposes) as ConsentPurpose[]).map((p) => { const purpose = data.purposes[p]; const current = data.consents[p]; return <div className="setting-row" key={p}><div><h2>{purpose.label}</h2><p>{purpose.description}</p><p className="setting-meta">{current ? `${current.granted ? 'Given' : 'Withdrawn'} ${formatDateTime(current.at)} · terms ${current.termsVersion}` : 'Not given yet'}</p></div>{purpose.required ? (data.needsAcceptance ? <button className="account-button" disabled={busy} onClick={() => void run(() => customerApi.setConsent(p, true))}>Accept current version</button> : <span className="setting-meta">Needed for the service</span>) : <button className={`toggle ${current?.granted ? 'on' : ''}`} role="switch" aria-checked={current?.granted ?? false} aria-label={purpose.label} disabled={busy} onClick={() => void run(() => customerApi.setConsent(p, !(current?.granted ?? false)))}><i /></button>}</div> })}
    <div className="setting-row"><div><h2>A copy of your data</h2><p>Everything we hold about you as a JSON file: account, properties, bookings, payments, help requests, documents and consents.</p></div><button className="account-button" disabled={busy} onClick={() => void download()}>Download</button></div>
    <div className="setting-row"><div><h2>Delete your account</h2>{open ? <p>Requested {formatDateTime(open.requestedAt)} ({open.id}). We complete it once nothing is in progress for you.</p> : <p>We delete your documents and contact details and remove your name from bookings and help requests. Payment records stay without your name; a property&apos;s report describes the building and stays without any link to you.</p>}</div>{open ? <button className="account-button" disabled={busy} onClick={() => void run(() => customerApi.cancelDeletion())}>Cancel request</button> : confirm ? <span className="setting-actions"><button className="account-button account-button--danger" disabled={busy} onClick={() => void run(async () => { await customerApi.requestDeletion(''); setConfirm(false) })}>Yes, delete</button><button className="account-button" onClick={() => setConfirm(false)}>Keep</button></span> : <button className="account-button" onClick={() => setConfirm(true)}>Request deletion</button>}</div>
  </div>
}

const caseStatus: Record<SupportCase['status'], string> = { OPEN: 'Open', WAITING_ON_CUSTOMER: 'Waiting for your reply', IN_PROGRESS: 'We are working on it', RESOLVED: 'Resolved', CLOSED: 'Closed' }

function Help() {
  const [cases, setCases] = useState<SupportCase[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [kind, setKind] = useState<CaseKind>('QUESTION')
  const [subject, setSubject] = useState('')
  const [text, setText] = useState('')
  const [jobId, setJobId] = useState('')
  const [jobs, setJobs] = useState<{ id: string; label: string }[]>([])
  const [reply, setReply] = useState<Record<string, string>>({})
  const load = useCallback(() => customerApi.myCases().then(setCases).catch((e: unknown) => setError(errorText(e))), [])
  useEffect(() => { void load(); customerApi.myProperties().then((ps) => setJobs(ps.flatMap((p) => p.jobs.map((j) => ({ id: j.id, label: `${j.id} · ${p.title}` }))))).catch(() => undefined) }, [load])
  const submit = async (e: FormEvent) => { e.preventDefault(); setError(null); try { await customerApi.openCase({ kind, subject, text, jobId: jobId || null }); setSubject(''); setText(''); await load() } catch (err) { setError(errorText(err)) } }
  const send = async (id: string) => { try { await customerApi.replyCase(id, reply[id] ?? ''); setReply({ ...reply, [id]: '' }); await load() } catch (err) { setError(errorText(err)) } }
  return <div className="settings-list">
    {error && <p className="v0-alert" role="alert">{error}</p>}
    <form className="v0-case-form" onSubmit={(e) => void submit(e)}><label>Type<select value={kind} onChange={(e) => setKind(e.target.value as CaseKind)}><option value="QUESTION">Question</option><option value="COMPLAINT">Complaint</option><option value="DISPUTE">Dispute about an inspection</option></select></label><label>Booking {kind === 'DISPUTE' ? '(required)' : '(optional)'}<select value={jobId} required={kind === 'DISPUTE'} onChange={(e) => setJobId(e.target.value)}><option value="">None</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select></label><label>Subject<input value={subject} maxLength={140} required onChange={(e) => setSubject(e.target.value)} /></label><label>Message<textarea rows={4} value={text} maxLength={4000} required onChange={(e) => setText(e.target.value)} /></label><button className="account-button">Send</button></form>
    {cases?.length === 0 && <p className="setting-meta">No requests yet.</p>}
    {cases?.map((c) => <div className="setting-row setting-row--stack" key={c.id}><div><h2>{c.subject}</h2><p className="setting-meta">{c.id}{c.jobId ? ` · ${c.jobId}` : ''} · {caseStatus[c.status]} · updated {formatDateTime(c.updatedAt)}</p><ol className="v0-thread">{c.messages.map((m, i) => <li key={i} className={m.from === 'staff' ? 'is-staff' : ''}><small>{m.from === 'staff' ? 'Our team' : 'You'} · {formatDateTime(m.at)}</small><p>{m.text}</p></li>)}</ol>{c.status !== 'CLOSED' && <div className="v0-reply"><textarea aria-label={`Reply to ${c.subject}`} rows={2} value={reply[c.id] ?? ''} onChange={(e) => setReply({ ...reply, [c.id]: e.target.value })} /><button className="account-button" disabled={!(reply[c.id] ?? '').trim()} onClick={() => void send(c.id)}>Reply</button></div>}</div></div>)}
  </div>
}
