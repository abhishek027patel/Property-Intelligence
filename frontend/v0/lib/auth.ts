'use client'

import { useSyncExternalStore } from 'react'
import { createOidcClient } from '@pi/web-auth/oidc'
import { OIDC_CLIENT_ID, OIDC_ISSUER } from '@/lib/config'

/** Customer sign-in with Keycloak realm pi-customers (ADR-004). Shared implementation in @pi/web-auth. */
export const customerAuth = createOidcClient({ issuer: OIDC_ISSUER, clientId: OIDC_CLIENT_ID, storageKey: 'pi.customer.v0' })

export function useCustomer() {
  const session = useSyncExternalStore(customerAuth.subscribe, customerAuth.currentSession, () => null)
  return { enabled: customerAuth.enabled, signedIn: session !== null, name: session?.name ?? '', email: session?.email ?? null }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts.length ? parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') : '·'
}
