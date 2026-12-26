"use client";

import Link from "next/link";
import { useState } from "react";
import { formatDate } from "@pi/domain/format";
import { usingApi, useApiList } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import { TableScroll } from "@/components/shell/table-scroll";
import type { VendorRow } from "./vendor-types";

type Filter = "" | "waiting" | "approved" | "suspended";

const matches = (v: VendorRow, f: Filter) =>
  f === "" ||
  (f === "waiting" && !v.states.platformApproved.yes && !v.states.platformApproved.suspended) ||
  (f === "approved" && v.states.platformApproved.yes) ||
  (f === "suspended" && v.states.platformApproved.suspended);

/** Vendors (SSOT 37): who has registered and what staff have checked. */
export default function VendorsList() {
  const [filter, setFilter] = useState<Filter>("waiting");
  const { data, error } = useApiList<VendorRow>("/v1/admin/vendors");
  if (!usingApi) return <NeedsApi title="Vendors" />;
  const rows = (data ?? []).filter((v) => !v.deletedAt && matches(v, filter));
  return (
    <main className="ops-page">
      <header className="ops-head"><div><p className="ops-kicker">PARTNERS</p><h1>Vendors</h1></div></header>
      <p className="ops-muted">Each state is checked on its own. Platform approval does not mean the vendor holds a licence, and no state is a guarantee of their work.</p>
      <div className="ops-filters">
        <label className="ops-field"><span>Show</span>
          <select className="ops-input" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="waiting">Waiting for approval</option>
            <option value="approved">Approved</option>
            <option value="suspended">Suspended</option>
            <option value="">All</option>
          </select>
        </label>
      </div>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Vendors"><table className="ops-table">
        <thead><tr><th>Vendor</th><th>Work</th><th>Cities</th><th>Verified</th><th>Licensed</th><th>Approved</th><th>Confirmed jobs</th><th>Registered</th></tr></thead>
        <tbody>
          {data && rows.length === 0 && <tr><td colSpan={8} className="ops-muted">No vendors here.</td></tr>}
          {rows.map((v) => (
            <tr key={v.id}>
              <td><Link href={`/vendors/${v.id}`} className="ops-card-id">{v.id}</Link><br />{v.businessName}{v.dormantSince ? <><br /><span className="ops-muted">Not in use since {formatDate(v.dormantSince)}: no leads</span></> : null}</td>
              <td>{v.categories.join(", ")}</td>
              <td>{v.cities.join(", ")}</td>
              <td>{v.states.verified.yes ? "Yes" : "No"}</td>
              <td>{v.states.licensed.categories.join(", ") || "—"}</td>
              <td>{v.states.platformApproved.suspended ? "Suspended" : v.states.platformApproved.yes ? "Yes" : "No"}</td>
              <td>{v.states.historicallyVerified.confirmedCompletions}</td>
              <td>{formatDate(v.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
    </main>
  );
}
