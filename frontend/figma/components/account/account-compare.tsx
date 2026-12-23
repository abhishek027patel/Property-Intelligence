"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { comparisonRows, compareProblem, NOT_AVAILABLE } from "@pi/domain/customer-views";
import { useMyReports } from "@/lib/customer/use-my-reports";
import { AccountHeader } from "./my-properties";
import SignedOut from "./signed-out";

const MISSING = new Set([NOT_AVAILABLE, "Not provided"]);

/** Compare 2–4 delivered reports (SSOT 131.15). Missing values are said, never scored as zero. */
export default function AccountCompare() {
  const { signedIn, workspaces, error, loading } = useMyReports();
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    const ids = new URLSearchParams(window.location.search).get("ids")?.split(",").filter(Boolean) ?? [];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is known only in the browser, after the server's HTML is taken over
    if (ids.length) setSelected(ids.slice(0, 4));
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (selected.length) url.searchParams.set("ids", selected.join(","));
    else url.searchParams.delete("ids");
    window.history.replaceState(null, "", url);
  }, [selected]);

  const chosen = useMemo(() => selected.map((id) => workspaces.find((w) => w.property.id === id)).filter((w) => w !== undefined), [selected, workspaces]);
  const rows = useMemo(() => comparisonRows(chosen), [chosen]);

  if (!signedIn) return <SignedOut title="Compare properties" returnTo="/account/compare" />;
  const problem = compareProblem(chosen.length);
  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < 4 ? [...cur, id] : cur));

  return (
    <div className="acct-shell">
      <AccountHeader />
      <main className="acct-page acct-search">
        <div className="acct-head"><div><p className="acct-kicker">COMPARE</p><h1>Compare your properties</h1></div></div>
        <p className="acct-muted">Choose two to four properties with a delivered report. Only what the reports support is compared; anything missing says so.</p>
        {error && <p className="acct-alert" role="alert">{error}</p>}
        {loading && <p className="acct-muted" role="status">Loading your reports…</p>}
        {!loading && workspaces.length < 2 && (
          <section className="acct-empty">
            <h2>Comparison needs two delivered reports</h2>
            <p className="acct-muted">You have {workspaces.length === 0 ? "no delivered reports yet" : "one delivered report"}. Book an inspection for another property to compare.</p>
            <Link className="acct-button" href="/account">Go to your properties →</Link>
          </section>
        )}
        {workspaces.length >= 2 && (
          <fieldset className="acct-pick">
            <legend className="sr-only">Properties to compare (up to four)</legend>
            {workspaces.map((w) => (
              <label key={w.property.id}>
                <input type="checkbox" checked={selected.includes(w.property.id)} disabled={!selected.includes(w.property.id) && selected.length >= 4} onChange={() => toggle(w.property.id)} />
                {w.property.title} <span className="acct-muted">({w.property.id} · {w.property.location})</span>
              </label>
            ))}
          </fieldset>
        )}
        {workspaces.length >= 2 && problem && <p className="acct-muted" role="status">{problem}</p>}
        {!problem && (
          <div className="acct-compare-wrap" role="region" aria-label="Comparison" tabIndex={0}>
            <table className="acct-compare">
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">Measure</span></th>
                  {chosen.map((w) => <th key={w.property.id} scope="col"><Link href={`/properties/${encodeURIComponent(w.property.id)}/report`}>{w.property.id}</Link></th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label}>
                    <th scope="row">{r.label}{r.note && <small>{r.note}</small>}</th>
                    {r.values.map((v, i) => <td key={i} className={MISSING.has(v) ? "is-missing" : undefined}>{v}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
