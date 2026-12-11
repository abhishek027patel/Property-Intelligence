"use client";

import { useEffect, useMemo, useState } from "react";
import type { OpsJob } from "@pi/domain/operations";
import { api, usingApi } from "@/lib/api/client";
import { API_URL, OIDC_ISSUER } from "@/lib/config";
import { CSRF_HEADERS } from "@pi/web-auth/session";
import { devActor } from "@/lib/auth/roles";

/** One audit row, whichever source it came from. */
export type AuditRow = { id: string; at: string; actorName: string; action: string; entityType: string; entityId: string; before: unknown; after: unknown };

/** API: the platform audit log (every write, with before/after). Sample: the per-job audit entries. */
export function useAuditLog(jobs: OpsJob[], query: { text: string }) {
  const [remote, setRemote] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!usingApi) return;
    let live = true;
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ limit: "1000", ...(query.text.trim() ? { q: query.text.trim() } : {}) });
      api<AuditRow[]>(`/v1/admin/audit?${qs.toString()}`)
        .then(({ data }) => live && (setRemote(data), setError(null)))
        .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not load the audit log"));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query.text]);

  const sample = useMemo<AuditRow[]>(
    () =>
      jobs
        .flatMap((j) => j.audit.map((e, i) => ({ id: `${j.id}-${i}`, at: e.at, actorName: e.actor, action: e.action, entityType: "job", entityId: j.id, before: null, after: null })))
        .sort((a, b) => b.at.localeCompare(a.at)),
    [jobs],
  );

  if (usingApi) return { rows: remote ?? [], ready: remote !== null || error !== null, error };
  const q = query.text.trim().toLowerCase();
  return { rows: q ? sample.filter((r) => `${r.entityId} ${r.action}`.toLowerCase().includes(q)) : sample, ready: true, error: null };
}

/** API export: the server builds the CSV and records the export in the audit log. */
export async function exportAuditCsv(text: string): Promise<Blob> {
  const headers: Record<string, string> = { "content-type": "application/json", "idempotency-key": crypto.randomUUID() };
  if (OIDC_ISSUER) Object.assign(headers, CSRF_HEADERS);
  else {
    const a = devActor();
    Object.assign(headers, { "x-actor-role": a.role, "x-actor-id": a.id, "x-actor-name": a.name });
  }
  const res = await fetch(`${OIDC_ISSUER ? "/bff/api" : API_URL}/v1/admin/audit/export`, { method: "POST", headers, body: JSON.stringify(text.trim() ? { q: text.trim() } : {}) });
  if (!res.ok) throw new Error(res.status === 403 ? "Your role cannot export the audit log." : `Export failed (${res.status})`);
  return res.blob();
}

export { api };
