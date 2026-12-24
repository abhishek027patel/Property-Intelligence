"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatDate } from "@pi/domain/format";
import { useApi, usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import { TableScroll } from "@/components/shell/table-scroll";

type Row = { id: string; title: string; location: string; source: string; createdAt: string; mergedInto: string | null; customerName: string | null; jobs: number; possibleDuplicates: number };

/** Customers & properties (SSOT 140.4): search by Property ID, address, city or customer name. */
export default function CustomersSearch() {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error } = useApi<Row[]>(`/v1/admin/properties${debounced ? `?q=${encodeURIComponent(debounced)}` : ""}`);
  if (!usingApi) return <NeedsApi title="Customers & properties" />;
  return (
    <main className="ops-page">
      <header className="ops-head"><div><p className="ops-kicker">CUSTOMERS & PROPERTIES</p><h1>Properties</h1></div></header>
      <label className="ops-field" style={{ maxWidth: 520 }}><span>Search</span><input className="ops-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Property ID, address, city or customer name" /></label>
      {data && data.length === 200 && <p className="ops-muted">The newest 200 are shown. Search to find older ones.</p>}
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Customers"><table className="ops-table">
        <thead><tr><th>Property</th><th>Customer</th><th>Address / listing</th><th>Jobs</th><th>Same customer’s duplicates</th><th>Added</th></tr></thead>
        <tbody>
          {data?.length === 0 && <tr><td colSpan={6} className="ops-muted">No properties match.</td></tr>}
          {data?.map((p) => (
            <tr key={p.id}>
              <td><Link href={`/customers/${p.id}`} className="ops-card-id">{p.id}</Link><br />{p.title} · {p.location}{p.mergedInto ? ` · merged into ${p.mergedInto}` : ""}</td>
              <td>{p.customerName ?? "—"}</td>
              <td>{p.source}</td>
              <td>{p.jobs}</td>
              <td>{p.possibleDuplicates || "—"}</td>
              <td>{formatDate(p.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
    </main>
  );
}
