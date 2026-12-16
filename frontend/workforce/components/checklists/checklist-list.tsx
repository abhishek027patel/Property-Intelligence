"use client";

import Link from "next/link";
import type { ChecklistStatus } from "@pi/domain/checklists";
import { formatDate } from "@pi/domain/format";
import { useApi, usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import { TableScroll } from "@/components/shell/table-scroll";

type Row = { id: string; family: string; version: number; title: string; status: ChecklistStatus; itemCount: number; author: string; approvedBy: string | null; publishedAt: string | null; changeNote: string };
export const statusText: Record<ChecklistStatus, string> = { DRAFT: "Draft", IN_REVIEW: "In review", PUBLISHED: "Published (in use)", RETIRED: "Retired" };

/** Checklist & taxonomy versions (SSOT 23, 140.4). */
export default function ChecklistList() {
  const { data, error } = useApi<Row[]>("/v1/admin/checklists");
  if (!usingApi) return <NeedsApi title="Checklists" />;
  return (
    <main className="ops-page">
      <header className="ops-head"><div><p className="ops-kicker">CHECKLISTS</p><h1>Inspection checklists</h1></div></header>
      <p className="ops-muted">New jobs use the published version. A version is drafted, submitted, and approved by a second person before it is published; jobs keep the version they were scheduled with.</p>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Checklists"><table className="ops-table">
        <thead><tr><th>Version</th><th>Title</th><th>Status</th><th>Items</th><th>Change</th><th>Published</th></tr></thead>
        <tbody>
          {data?.map((c) => (
            <tr key={c.id}>
              <td><Link className="ops-card-id" href={`/checklists/${c.id}`}>{c.id}</Link></td>
              <td>{c.title}</td>
              <td>{statusText[c.status]}</td>
              <td>{c.itemCount}</td>
              <td>{c.changeNote}</td>
              <td>{c.publishedAt ? `${formatDate(c.publishedAt)} · approved by ${c.approvedBy}` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
    </main>
  );
}
