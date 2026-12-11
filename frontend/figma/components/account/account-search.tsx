"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { searchEntries, searchIndex, searchKindLabel, type SearchEntry, type SearchKind } from "@pi/domain/customer-views";
import { useMyReports } from "@/lib/customer/use-my-reports";
import { AccountHeader } from "./my-properties";
import SignedOut from "./signed-out";

const KINDS: SearchKind[] = ["property", "finding", "document", "passport"];

function href(e: SearchEntry, withReport: Set<string>): string {
  const id = encodeURIComponent(e.propertyId);
  if (e.kind === "property") return withReport.has(e.propertyId) ? `/properties/${id}/report` : `/account/properties/${id}/documents`;
  return `/properties/${id}/${e.path}`;
}

/** Search your properties and delivered reports (SSOT 131.15). Queries are not stored. */
export default function AccountSearch() {
  const { signedIn, properties, workspaces, error, loading } = useMyReports();
  const [query, setQuery] = useState("");
  const [kinds, setKinds] = useState<SearchKind[]>(KINDS);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if ((e.key === "/" && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const index = useMemo(() => searchIndex(properties ?? [], workspaces), [properties, workspaces]);
  const results = useMemo(() => searchEntries(index, query, kinds), [index, query, kinds]);
  const withReport = useMemo(() => new Set(workspaces.map((w) => w.property.id)), [workspaces]);

  if (!signedIn) return <SignedOut title="Search" returnTo="/account/search" />;
  const toggle = (k: SearchKind) => setKinds((cur) => (cur.includes(k) ? (cur.length > 1 ? cur.filter((x) => x !== k) : cur) : [...cur, k]));

  return (
    <div className="acct-shell">
      <AccountHeader />
      <main className="acct-page acct-search">
        <div className="acct-head"><div><p className="acct-kicker">SEARCH</p><h1>Find anything in your properties</h1></div></div>
        <div className="acct-search-box">
          <label htmlFor="acct-q" className="sr-only">Search properties, findings, documents and Passport records</label>
          <input id="acct-q" ref={input} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Property ID, address, finding, document…" autoComplete="off" />
          <kbd aria-hidden="true">/</kbd>
        </div>
        <div className="acct-filters" role="group" aria-label="Filter results">
          {KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={kinds.includes(k)} onClick={() => toggle(k)}>{searchKindLabel[k]}</button>
          ))}
        </div>
        {error && <p className="acct-alert" role="alert">{error}</p>}
        {loading && <p className="acct-muted" role="status">Loading your properties and reports…</p>}
        <p className="acct-muted" role="status" aria-live="polite">
          {query.trim() === "" ? "Searches your properties and their delivered reports. Searches are not saved." : `${results.length} result${results.length === 1 ? "" : "s"}`}
        </p>
        {query.trim() !== "" && results.length === 0 && !loading && (
          <p className="acct-muted">Nothing matches. Try a Property ID, a room or a system such as &ldquo;plumbing&rdquo;.</p>
        )}
        <ul className="acct-results">
          {results.slice(0, 100).map((r, i) => (
            <li key={`${r.kind}-${r.propertyId}-${r.detail}-${i}`}>
              <Link href={href(r, withReport)}>
                <small>{searchKindLabel[r.kind]}</small>
                <strong>{r.title}</strong>
                <span className="acct-muted">{r.detail}</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
