'use client'

import { useState } from 'react'
import { Download } from 'lucide-react'
import { customerApi, errorText } from '@/lib/api'

/** Downloads the published report as a PDF built by the API (signed-in customers' own reports). */
export function DownloadReport({ propertyId }: { propertyId: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const download = async () => {
    setBusy(true)
    setError(null)
    try {
      const url = URL.createObjectURL(await customerApi.reportPdf(propertyId))
      const a = document.createElement('a')
      a.href = url
      a.download = `Property-Health-Report-${propertyId}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return <>
    <button type="button" className="pi-outline-button" disabled={busy} onClick={() => void download()}><Download /> {busy ? 'Preparing PDF…' : 'Download PDF'}</button>
    {error && <small role="alert" className="v0-download-error">{error}</small>}
  </>
}
