"use client";

import { useState } from "react";
import { customerApi, errorText } from "@/lib/customer/api";

/** Downloads the published report as a PDF built by the API (signed-in customers' own reports). */
export default function DownloadReport({ propertyId }: { propertyId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const blob = await customerApi.reportPdf(propertyId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Property-Health-Report-${propertyId}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="pi-download-report" disabled={busy} onClick={() => void download()}>
        {busy ? "Preparing PDF…" : "Download PDF"} <i aria-hidden="true">↓</i>
      </button>
      {error && <small role="alert" className="pi-download-report__error">{error}</small>}
    </>
  );
}
