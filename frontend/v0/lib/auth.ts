'use client'

import { useSyncExternalStore } from 'react'
import { createSessionClient } from '@pi/web-auth/session'
import { CUSTOMER_ACCOUNTS } from '@/lib/config'

/**
 * Customer sign-in with Keycloak realm pi-customers (ADR-004) through this app's server (/bff): tokens stay in an
 * HttpOnly cookie, never in browser JavaScript. Shared implementation in @pi/web-auth.
 */
export const customerAuth = createSessionClient({ enabled: CUSTOMER_ACCOUNTS })

export function useCustomer() {
  const session = useSyncExternalStore(customerAuth.subscribe, customerAuth.currentSession, () => null)
  const loaded = useSyncExternalStore(customerAuth.subscribe, customerAuth.loaded, () => false)
  return { enabled: customerAuth.enabled, loading: customerAuth.enabled && !loaded, signedIn: session !== null, name: session?.name ?? '', email: session?.email ?? null }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts.length ? parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') : '·'
}
