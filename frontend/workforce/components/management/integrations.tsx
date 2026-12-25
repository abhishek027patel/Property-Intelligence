"use client";

import { useApi, usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import { TableScroll } from "@/components/shell/table-scroll";

type Row = { area: string; provider: string; configured: boolean; detail: string; /** Not called for now, because it keeps failing. */ pausedUntil?: string | null };

/** Integrations status (SSOT 140.5 W3): what this deployment is connected to. Never shows keys. */
export default function IntegrationsView() {
  const { data, error } = useApi<Row[]>("/v1/admin/integrations");
  if (!usingApi) return <NeedsApi title="Integrations" />;
  const paused = data?.filter((r) => r.pausedUntil) ?? [];
  return (
    <main className="ops-page">
      <header className="ops-head"><div><p className="ops-kicker">INTEGRATIONS</p><h1>What this deployment is connected to</h1></div></header>
      <p className="ops-muted">Providers are chosen with environment variables on the server (see backend/monolith/README.md). Keys are never shown here.</p>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      {paused.length > 0 && <p className="ops-message ops-message--bad" role="status">Not answering: {paused.map((r) => r.area).join(", ")}. It kept failing, so it is asked again only every half minute. Everything else keeps working.</p>}
      <TableScroll label="Integrations"><table className="ops-table">
        <thead><tr><th>Area</th><th>Provider</th><th>Status</th><th>Detail</th></tr></thead>
        <tbody>
          {data?.map((r) => (
            <tr key={r.area}>
              <td>{r.area}</td>
              <td>{r.provider}</td>
              <td><span className={`ops-pill ${r.configured && !r.pausedUntil ? "ops-pill--ok" : "ops-pill--warn"}`}>{r.pausedUntil ? "Not answering" : r.configured ? "Connected" : "Not connected"}</span></td>
              <td>{r.detail}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
    </main>
  );
}
