"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { DOCUMENT_TYPES, documentStatusLabel, type DocumentType } from "@pi/domain/documents";
import type { MissingDocument, PropertyDocument } from "@pi/domain/property";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { customerAuth, useCustomer } from "@/lib/customer/auth";
import { customerApi, errorText } from "@/lib/customer/api";
import { AccountHeader } from "./my-properties";
import { useSite } from "@/lib/site";
import AiDocumentSummary from "@/components/layers/ai-document-summary";

const ACCEPT = "application/pdf,image/jpeg,image/png";

/** Upload property documents and see their review status (SSOT 21). Review is not a title guarantee. */
export default function PropertyDocuments({ propertyId }: { propertyId: string }) {
  const uploadsOn = useSite()?.features.documentUploads ?? true;
  const { signedIn } = useCustomer();
  const [data, setData] = useState<{ documents: PropertyDocument[]; missing: MissingDocument[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<DocumentType>("Sale deed");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(
    () => customerApi.documents(propertyId).then(setData).catch((e: unknown) => setError(errorText(e))),
    [propertyId],
  );
  useEffect(() => {
    if (CUSTOMER_ACCOUNTS && signedIn) void load();
  }, [signedIn, load]);

  if (!CUSTOMER_ACCOUNTS || !signedIn) {
    return (
      <div className="acct-shell"><AccountHeader /><main className="acct-page acct-narrow">
        <h1>Property documents</h1>
        {CUSTOMER_ACCOUNTS ? <button type="button" className="acct-button" onClick={() => void customerAuth.signIn(window.location.pathname)}>Sign in</button> : <p className="acct-muted">Accounts are not open yet.</p>}
      </main></div>
    );
  }

  const upload = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) return setError("Choose a file.");
    if (!ACCEPT.split(",").includes(file.type)) return setError("Upload a PDF, JPEG or PNG.");
    if (file.size > 25 * 1024 * 1024) return setError("Files up to 25 MB.");
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await customerApi.uploadDocument(propertyId, type, file, date || null);
      setDone(`${type} uploaded. Our team will review it.`);
      if (fileRef.current) fileRef.current.value = "";
      void load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="acct-shell">
      <AccountHeader />
      <main className="acct-page">
        <Link href="/account" className="acct-muted">← My properties</Link>
        <div className="acct-head"><div><p className="acct-kicker">{propertyId}</p><h1>Property documents</h1></div></div>
        <p className="acct-muted">We check documents for consistency and gaps and can arrange professional review. This is evidence support, not a legal title guarantee.</p>
        {!uploadsOn && <p className="acct-muted" role="status">Document uploads are paused for now. Please try again later.</p>}
        {uploadsOn && <section className="acct-form">
          <h2>Upload a document</h2>
          <label>Document<select value={type} onChange={(e) => setType(e.target.value as DocumentType)}>{DOCUMENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>Date on the document (optional)<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label>File (PDF, JPEG or PNG, up to 25 MB)<input ref={fileRef} type="file" accept={ACCEPT} /></label>
          {error && <p className="acct-alert" role="alert">{error}</p>}
          {done && <p className="acct-ok" role="status">{done}</p>}
          <button type="button" className="acct-button" disabled={busy} onClick={() => void upload()}>{busy ? "Uploading…" : "Upload"}</button>
        </section>}
        {data && data.missing.length > 0 && (
          <section className="acct-card acct-card--stack">
            <h2>Usually needed and not received yet</h2>
            <ul className="acct-missing">{data.missing.map((m) => <li key={m.type}><strong>{m.type}</strong> — {m.why}</li>)}</ul>
          </section>
        )}
        <ul className="acct-list">
          {data?.documents.map((d) => (
            <li key={d.id} className="acct-card">
              <div className="acct-card-main"><h2>{d.type}</h2><p className="acct-muted">{d.source}{d.documentDate ? ` · dated ${d.documentDate}` : ""}</p></div>
              <div className="acct-card-status"><strong>{documentStatusLabel[d.status]}</strong>{d.note && <span className="acct-muted">{d.note}</span>}</div>
              {d.aiSummary && <AiDocumentSummary summary={d.aiSummary} />}
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
