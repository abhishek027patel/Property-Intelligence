"use client";

import { useState } from "react";
import type { DeletionPlan, DeletionRequest } from "@pi/domain/privacy";
import { act, useApi, usingApi } from "@/lib/api";
import { formatDate } from "@/lib/format";

type Privacy = Pick<DeletionPlan, "holds" | "erase" | "retain"> & { deletionRequest: DeletionRequest | null };

/** Everything we hold about the vendor, as a file (DPDP Act, right of access). */
function DownloadData() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    const r = await act("/v1/partner/me/data-export", "POST");
    setBusy(false);
    setProblem(r.ok ? null : r.message);
    if (!r.ok) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `my-property-intelligence-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="pp-section" aria-labelledby="my-data">
      <h2 id="my-data">Your data</h2>
      <div className="pp-panel">
        <p className="pp-muted">Download everything we hold about you: your business profile, quotes, projects and the list of your files. Customers&apos; contact details are not in it.</p>
        {problem && <p className="pp-alert" role="alert">{problem}</p>}
        <div className="pp-actions" style={{ marginTop: 16 }}>
          <button type="button" className="pp-button is-quiet" disabled={busy || !usingApi} onClick={() => void download()}>Download my data</button>
        </div>
      </div>
    </section>
  );
}

/** The vendor asks for their account to be deleted (DPDP Act). They see first what goes, what stays and what stops it. */
export default function DeleteAccount() {
  const { data, error, reload } = useApi<Privacy>("/v1/partner/me/privacy");
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(path: string, body?: unknown) {
    setBusy(true);
    const r = await act(path, "POST", body);
    setBusy(false);
    setConfirming(false);
    setProblem(r.ok ? null : r.message);
    if (r.ok) reload();
  }

  const open = data?.deletionRequest?.status === "RECEIVED" ? data.deletionRequest : null;
  return (<>
    <DownloadData />
    <section className="pp-section" aria-labelledby="delete">
      <h2 id="delete">Delete your account</h2>
      {!usingApi && <p className="pp-muted">You can ask for this once the portal is connected.</p>}
      {(error || problem) && <p className="pp-alert" role="alert">{problem ?? error?.message}</p>}
      {data && (
        <div className="pp-panel">
          {open ? (
            <>
              <p className="pp-ok" role="status">You asked for deletion on {formatDate(open.requestedAt)} ({open.id}). Our team carries it out once nothing is open.</p>
              <div className="pp-actions" style={{ marginTop: 16 }}>
                <button type="button" className="pp-button is-quiet" disabled={busy} onClick={() => void run("/v1/partner/me/deletion-request/cancel")}>Take the request back</button>
              </div>
            </>
          ) : (
            <>
              <h3>What we delete</h3>
              <ul>{data.erase.map((x) => <li key={x}>{x}</li>)}</ul>
              <h3>What stays</h3>
              <ul>{data.retain.map((x) => <li key={x.what}>{x.what}. {x.why}</li>)}</ul>
              {data.holds.length > 0 && (
                <>
                  <h3>What has to finish first</h3>
                  <ul>{data.holds.map((x) => <li key={x}>{x}</li>)}</ul>
                </>
              )}
              <label className="pp-field" style={{ marginTop: 16 }}>
                <span>Reason (optional)</span>
                <textarea className="pp-input" rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <div className="pp-actions" style={{ marginTop: 16 }}>
                {confirming ? (
                  <>
                    <button type="button" className="pp-button" disabled={busy} onClick={() => void run("/v1/partner/me/deletion-request", { reason })}>Yes, ask for deletion</button>
                    <button type="button" className="pp-button is-quiet" onClick={() => setConfirming(false)}>Keep my account</button>
                  </>
                ) : (
                  <button type="button" className="pp-button is-quiet" onClick={() => setConfirming(true)}>Ask for deletion</button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  </>);
}
