'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { customerAuth } from '@/lib/auth'

/** Keycloak returns here after sign-in (Authorization Code + PKCE). */
export default function AuthCallbackPage() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    customerAuth
      .completeSignIn(new URLSearchParams(window.location.search))
      .then((to) => router.replace(to === '/' ? '/dashboard' : to))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Sign-in failed'))
  }, [router])
  return (
    <main className="v0-state v0-state--page">
      {error ? (
        <>
          <h1>Sign-in did not complete.</h1>
          <p role="alert">{error}</p>
          <Link className="pi-light-button" href="/login">Try again</Link>
        </>
      ) : (
        <p role="status">Signing you in…</p>
      )}
    </main>
  )
}
