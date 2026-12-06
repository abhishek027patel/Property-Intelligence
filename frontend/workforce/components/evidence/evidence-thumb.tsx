"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { JobEvidence } from "@/lib/evidence/evidence";

/** A protected evidence photo, loaded with the staff user's token. Opens full size in a new tab. */
export default function EvidenceThumb({ item }: { item: JobEvidence }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl: string | null = null;
    let live = true;
    api<Blob>(`/v1/evidence/${encodeURIComponent(item.id)}/content`, { as: "blob" })
      .then(({ data }) => {
        if (!live) return;
        objectUrl = URL.createObjectURL(data);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.id]);
  return (
    <a className="ops-thumb" href={url ?? undefined} target="_blank" rel="noreferrer" aria-label={`Open ${item.fileName} (${item.id})`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- object URL of a protected file */}
      {url ? <img src={url} alt={item.fileName} /> : <span>{item.contentType.startsWith("image/") ? "Loading…" : item.fileName}</span>}
    </a>
  );
}
