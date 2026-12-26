"use client";

import { useState } from "react";
import { VENDOR_DOCUMENT_KINDS, type VendorDocumentKind } from "@pi/domain/vendors";
import DeleteAccount from "@/components/delete-account";
import ProfileForm from "@/components/profile-form";
import Registered from "@/components/registered";
import Shell from "@/components/shell";
import States from "@/components/states";
import { act, openProtected, uploadFile } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { VendorView } from "@/lib/types";

function Documents({ vendor, onChange }: { vendor: VendorView; onChange: () => void }) {
  const [kind, setKind] = useState<VendorDocumentKind>("GST certificate");
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!file) return setMessage({ ok: false, text: "Choose a file first." });
    setBusy(true);
    const up = await uploadFile(file, "credential");
    const r = up.ok ? await act("/v1/partner/me/documents", "POST", { fileId: up.data.fileId, kind }) : up;
    setBusy(false);
    setMessage(r.ok ? { ok: true, text: "Added. Our team will check it." } : { ok: false, text: r.message });
    if (r.ok) onChange();
  }
  return (
    <section className="pp-section" aria-labelledby="docs">
      <h2 id="docs">Documents for our checks</h2>
      {vendor.documents.length ? (
        <ul className="pp-list">
          {vendor.documents.map((d) => (
            <li key={d.fileId} className="pp-row">
              <div>
                <h3>{d.kind}</h3>
                <p className="pp-small">
                  {d.fileName} · added {formatDate(d.uploadedAt)}
                </p>
              </div>
              <button type="button" className="pp-link" onClick={async () => setMessage((await openProtected(`/v1/partner-files/${d.fileId}/content`)) ? { ok: false, text: "Could not open the file." } : null)}>
                Open
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pp-empty">No documents yet. Upload your GST certificate or trade licence so we can verify your business.</p>
      )}
      <div className="pp-panel pp-form" style={{ marginTop: 16 }}>
        <div className="pp-two">
          <label className="pp-field">
            <span>Document</span>
            <select className="pp-input" value={kind} onChange={(e) => setKind(e.target.value as VendorDocumentKind)}>
              {VENDOR_DOCUMENT_KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label className="pp-field">
            <span>File (PDF, JPEG or PNG, up to 20 MB)</span>
            <input className="pp-input" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
        </div>
        {message && <p className={message.ok ? "pp-ok" : "pp-alert"} role={message.ok ? "status" : "alert"}>{message.text}</p>}
        <div className="pp-actions">
          <button type="button" className="pp-button" onClick={() => void add()} disabled={busy}>
            Upload document
          </button>
        </div>
      </div>
    </section>
  );
}

export default function Profile() {
  const [editing, setEditing] = useState(false);
  return (
    <Shell>
      <Registered>
        {(vendor, reload) => (
          <>
            <p className="pp-kicker">Business profile</p>
            <h1 className="pp-title">{vendor.businessName}</h1>
            <p className="pp-lede">
              {vendor.categories.join(", ")} · {vendor.cities.join(", ")}
            </p>
            <section className="pp-section" aria-labelledby="states">
              <h2 id="states">Where you stand</h2>
              <States states={vendor.states} />
              <p className="pp-muted" style={{ marginTop: 10 }}>
                These are separate checks, shown to customers beside your quotes. None of them is a rating.
              </p>
            </section>
            <Documents vendor={vendor} onChange={reload} />
            <section className="pp-section" aria-labelledby="details">
              <h2 id="details">Details</h2>
              {editing ? (
                <ProfileForm
                  initial={vendor}
                  onSaved={() => {
                    setEditing(false);
                    reload();
                  }}
                />
              ) : (
                <div className="pp-panel">
                  <p>
                    {vendor.contactName} · {vendor.phone}
                    {vendor.gstin ? ` · GSTIN ${vendor.gstin}` : ""}
                  </p>
                  {vendor.about && <p className="pp-small" style={{ marginTop: 8 }}>{vendor.about}</p>}
                  <div className="pp-actions" style={{ marginTop: 16 }}>
                    <button type="button" className="pp-button is-quiet" onClick={() => setEditing(true)}>
                      Edit details
                    </button>
                  </div>
                </div>
              )}
            </section>
            <DeleteAccount />
          </>
        )}
      </Registered>
    </Shell>
  );
}
