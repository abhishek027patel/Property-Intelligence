'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, LockKeyhole, Mail, Smartphone } from 'lucide-react'

type AuthMode = 'email' | 'mobile'
type AuthKind = 'login' | 'signup' | 'forgot'

const inputClass = 'w-full border border-[#d9ddd7] bg-transparent px-4 py-3 text-sm text-[#16201d] outline-none transition-colors placeholder:text-[#909a94] focus:border-[#69756e]'

function Brand() {
  return <Link href="/" className="auth-brand"><span className="auth-mark"><i /></span><span>PROPERTY <b>INTELLIGENCE</b></span></Link>
}

function AuthShell({ children, eyebrow }: { children: React.ReactNode; eyebrow: string }) {
  return <main className="auth-shell"><div className="auth-ambient" /><nav className="auth-nav"><Brand /><Link href="/" className="auth-back"><ArrowLeft size={14} /> Back to home</Link></nav><section className="auth-card-wrap"><div className="auth-card"><div className="auth-card-head"><span className="auth-eyebrow">{eyebrow}</span><span className="auth-lock"><LockKeyhole size={13} /> PRIVATE SPACE</span></div>{children}</div></section><footer className="auth-footer">© 2026 Property Intelligence <span>Built for better property decisions.</span></footer></main>
}

function SocialButtons() {
  return <div className="auth-socials"><button type="button"><span className="social-google">G</span> Continue with Google</button><button type="button"><span className="social-apple">●</span> Continue with Apple</button></div>
}

function AuthForm({ kind }: { kind: AuthKind }) {
  const [mode, setMode] = useState<AuthMode>('email')
  const [sent, setSent] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const isForgot = kind === 'forgot'
  const title = kind === 'login' ? 'Welcome back.' : kind === 'signup' ? 'Start with clarity.' : 'Reset your access.'
  const description = kind === 'login' ? 'Pick up where you left off.' : kind === 'signup' ? 'Create your private property workspace.' : 'We will send a secure reset link to your inbox.'
  if (submitted) return <div className="auth-success"><div className="success-icon"><Check size={20} /></div><h1>{kind === 'signup' ? 'Your space is ready.' : 'You are in.'}</h1><p>This is a mock authentication flow for the prototype. Your next step would open the property workspace.</p><Link href="/dashboard" className="auth-primary">Continue to dashboard <ArrowRight size={15} /></Link></div>
  if (sent) return <div className="auth-success"><div className="success-icon"><Mail size={20} /></div><h1>Check your inbox.</h1><p>A mock reset link has been sent to the email you provided.</p><button className="auth-primary" onClick={() => setSent(false)}>Try another address <ArrowRight size={15} /></button></div>
  return <><div className="auth-title"><h1>{title}</h1><p>{description}</p></div>{!isForgot && <div className="auth-mode"><button className={mode === 'email' ? 'active' : ''} onClick={() => setMode('email')}><Mail size={14} /> Email</button><button className={mode === 'mobile' ? 'active' : ''} onClick={() => setMode('mobile')}><Smartphone size={14} /> Mobile OTP</button></div>}<form className="auth-form" onSubmit={(event) => { event.preventDefault(); if (isForgot) setSent(true); else setSubmitted(true) }}>{kind === 'signup' && <label>Full name<input className={inputClass} placeholder="Your name" required /></label>}<label>{mode === 'mobile' && !isForgot ? 'Mobile number' : 'Email address'}<input className={inputClass} type={mode === 'mobile' && !isForgot ? 'tel' : 'email'} placeholder={mode === 'mobile' && !isForgot ? '+1 555 000 0000' : 'you@example.com'} required /></label>{!isForgot && <label>Password<input className={inputClass} type="password" placeholder="At least 8 characters" minLength={8} required /></label>}<div className="auth-form-meta">{!isForgot && <label className="auth-check"><input type="checkbox" /> <span>Remember this device</span></label>}{kind === 'login' && <Link href="/forgot-password">Forgot password?</Link>}</div><button className="auth-primary" type="submit">{isForgot ? 'Send reset link' : kind === 'signup' ? 'Create account' : 'Continue'} <ArrowRight size={15} /></button></form>{!isForgot && <><div className="auth-divider"><span>or continue with</span></div><SocialButtons /><p className="auth-switch">{kind === 'login' ? 'New to Property Intelligence?' : 'Already have an account?'} <Link href={kind === 'login' ? '/signup' : '/login'}>{kind === 'login' ? 'Create an account' : 'Sign in'}</Link></p></>}</>
}

export function AuthPage({ kind }: { kind: AuthKind }) { return <AuthShell eyebrow={kind === 'forgot' ? 'ACCOUNT RECOVERY' : 'YOUR PROPERTY SPACE'}><AuthForm kind={kind} /></AuthShell> }

export function ProfilePage() { return <AccountShell active="Profile"><div className="account-heading"><span className="auth-eyebrow">ACCOUNT / PROFILE</span><h1>Your profile.</h1><p>Keep the details behind your property decisions current.</p></div><div className="account-panel"><div className="profile-avatar">AS</div><div className="profile-info"><h2>Arjun Sharma</h2><p>arjun.sharma@example.com</p><span>Member since October 2026</span></div><button className="account-button">Edit profile</button></div><div className="account-grid"><InfoBlock title="Personal details" rows={['Full name|Arjun Sharma','Email|arjun.sharma@example.com','Mobile|Not added yet']} /><InfoBlock title="Workspace" rows={['Properties|3 saved','Reports|8 generated','Last active|Today']} /></div></AccountShell> }

function InfoBlock({ title, rows }: { title: string; rows: string[] }) { return <div className="info-block"><h2>{title}</h2>{rows.map((row) => { const [label, value] = row.split('|'); return <div className="info-row" key={label}><span>{label}</span><b>{value}</b></div> })}</div> }

export function AccountShell({ children, active }: { children: React.ReactNode; active: string }) { const links = ['Profile', 'Notifications', 'Privacy', 'Security']; return <main className="account-shell"><nav className="account-nav"><Brand /><Link href="/dashboard" className="auth-back"><ArrowLeft size={14} /> Dashboard</Link></nav><div className="account-layout"><aside className="account-sidebar"><span className="auth-eyebrow">ACCOUNT SETTINGS</span><h1>Make it<br /><em>yours.</em></h1><p>Manage your space, preferences, and access.</p><nav>{links.map((link) => <Link className={active === link ? 'active' : ''} href={link === 'Profile' ? '/profile' : `/settings?tab=${link.toLowerCase()}`} key={link}>{link}<ArrowRight size={13} /></Link>)}</nav></aside><section className="account-content">{children}</section></div></main> }

export function SettingsPage({ active = 'Notifications' }: { active?: string }) { const title = active === 'Notifications' ? 'What reaches you.' : active === 'Privacy' ? 'Your data, your call.' : 'Keep your space protected.'; const copy = active === 'Notifications' ? 'Choose which property moments deserve your attention.' : active === 'Privacy' ? 'Control how your property information is used across the platform.' : 'Review the security settings for your account.'; return <AccountShell active={active}><div className="account-heading"><span className="auth-eyebrow">ACCOUNT / {active.toUpperCase()}</span><h1>{title}</h1><p>{copy}</p></div><div className="settings-list">{(active === 'Notifications' ? [['Property changes','Get notified when saved property information changes.'],['Report ready','Know when a new intelligence report is complete.'],['Weekly digest','A quiet summary of your property workspace.']] : active === 'Privacy' ? [['Private by default','Your saved properties are only visible to you.'],['Evidence sharing','Ask before sharing reports or evidence.'],['Usage analytics','Help improve the product with anonymous usage data.']] : [['Two-step verification','Add another layer when signing in.'],['Active sessions','Review devices that have accessed your account.'],['Sign out everywhere','End all other active sessions.']]).map(([heading, text], index) => <div className="setting-row" key={heading}><div><h2>{heading}</h2><p>{text}</p></div><button className={`toggle ${index === 0 || (active === 'Privacy' && index === 1) ? 'on' : ''}`} aria-label={`Toggle ${heading}`}><i /></button></div>)}</div><div className="settings-note"><LockKeyhole size={15} /><span>These controls are part of the prototype. Real account security and privacy will be connected in a later release.</span></div></AccountShell> }
