'use client'

import { useCallback, useEffect, useState } from 'react'
import type { PropertyWorkspace } from '@pi/domain/property'
import { SAMPLE_PROPERTY_ID, samplePropertyWorkspace } from '@pi/domain/sample'
import { CUSTOMER_ACCOUNTS } from '@/lib/config'
import { useCustomer } from './auth'
import { customerApi, errorText, type MyProperty } from './api'

export { SAMPLE_PROPERTY_ID }

export type Load<T> = { state: 'loading' } | { state: 'signed-out' } | { state: 'error'; message: string } | { state: 'ready'; data: T }

const SAMPLE: Load<PropertyWorkspace> = { state: 'ready', data: samplePropertyWorkspace }
const LOADING: Load<PropertyWorkspace> = { state: 'loading' }

/** One property's workspace: the public sample, or the signed-in customer's own delivered report. */
export function useWorkspace(id: string): Load<PropertyWorkspace> {
  const { signedIn, loading } = useCustomer()
  const [got, setGot] = useState<{ id: string; load: Load<PropertyWorkspace> } | null>(null)
  const open = id !== SAMPLE_PROPERTY_ID && !loading && CUSTOMER_ACCOUNTS && signedIn
  useEffect(() => {
    if (!open) return
    let live = true
    customerApi
      .workspace(id)
      .then((data) => live && setGot({ id, load: { state: 'ready', data } }))
      .catch((e: unknown) => live && setGot({ id, load: { state: 'error', message: errorText(e) } }))
    return () => {
      live = false
    }
  }, [id, open])
  if (id === SAMPLE_PROPERTY_ID) return SAMPLE
  if (loading) return LOADING
  if (!open) return { state: 'signed-out' }
  return got?.id === id ? got.load : LOADING
}

/** The signed-in customer's properties; `reload` after a change. */
export function useMyProperties() {
  const { signedIn } = useCustomer()
  const [rows, setRows] = useState<MyProperty[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!CUSTOMER_ACCOUNTS || !signedIn) return
    let live = true
    customerApi
      .myProperties()
      .then((r) => live && setRows(r))
      .catch((e: unknown) => live && setError(errorText(e)))
    return () => {
      live = false
    }
  }, [signedIn, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { signedIn, rows, error, reload }
}

/** Properties plus the workspaces of those with a delivered report (search, compare). */
export function useMyReports() {
  const { signedIn, rows, error } = useMyProperties()
  const [workspaces, setWorkspaces] = useState<PropertyWorkspace[]>([])
  useEffect(() => {
    if (!rows) return
    let live = true
    void Promise.allSettled(rows.filter((p) => p.reportAvailable).map((p) => customerApi.workspace(p.id))).then((results) => {
      if (live) setWorkspaces(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
    })
    return () => {
      live = false
    }
  }, [rows])
  return { signedIn, properties: rows, workspaces, error, loading: signedIn && rows === null && error === null }
}
