"use client";

import { useEffect, useState } from "react";
import { api, usingApi } from "@/lib/api/client";

export type JobEvidence = { id: string; checklistItemId: string; fileName: string; contentType: string; status: "UPLOAD_PENDING" | "STORED"; createdAt: string; createdBy: string };

/** Stored evidence for one job (API mode). Sample mode has no files. */
export function useJobEvidence(jobId: string) {
  const [items, setItems] = useState<JobEvidence[]>([]);
  useEffect(() => {
    if (!usingApi) return;
    let live = true;
    api<JobEvidence[]>(`/v1/admin/jobs/${encodeURIComponent(jobId)}/evidence`)
      .then(({ data }) => live && setItems(data.filter((e) => e.status === "STORED")))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, [jobId]);
  return items;
}

/** Photos for a QA item: findings from the inspection are named F-<checklist item>. */
export function photosForFinding(items: JobEvidence[], findingId: string): JobEvidence[] {
  return items.filter((e) => `F-${e.checklistItemId}` === findingId);
}
