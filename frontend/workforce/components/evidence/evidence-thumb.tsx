"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { JobEvidence } from "@/lib/evidence/evidence";

const contentPath = (id: string) => `/v1/evidence/${encodeURIComponent(id)}/content`;

/** Loads a protected file with the staff user's token as an object URL; null until loaded. */
function useObjectUrl(path: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let objectUrl: string | null = null;
    let live = true;
    api<Blob>(path, { as: "blob" })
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
  }, [path]);
  return url;
}

/**
 * A protected evidence file. Photos show their small version (made on the inspector's phone; the full file when
 * there is none) and open full size in a new tab. Videos load only when asked, then play here.
 */
export default function EvidenceThumb({ item }: { item: JobEvidence }) {
  const video = item.contentType.startsWith("video/");
  const [wantFull, setWantFull] = useState(false);
  const thumb = useObjectUrl(video ? null : `${contentPath(item.id)}?variant=thumb`);
  const full = useObjectUrl(video && wantFull ? contentPath(item.id) : null);

  /** The tab opens on the click itself (so it is not blocked as a pop-up), then shows the photo once loaded. */
  const openFull = () => {
    const tab = window.open("", "_blank");
    if (!tab) return;
    tab.opener = null;
    api<Blob>(contentPath(item.id), { as: "blob" })
      .then(({ data }) => {
        tab.location.href = URL.createObjectURL(data);
      })
      .catch(() => tab.close());
  };

  if (video) {
    return full ? (
      // eslint-disable-next-line jsx-a11y/media-has-caption -- inspection evidence clip with no speech; the finding text beside it describes what it shows
      <video className="ops-thumb ops-thumb--video" src={full} controls preload="metadata" aria-label={`${item.fileName} (${item.id})`} />
    ) : (
      <button type="button" className="ops-thumb" onClick={() => setWantFull(true)} aria-label={`Play video ${item.fileName} (${item.id})`}>
        <span>{wantFull ? "Loading video…" : "Play video"}</span>
      </button>
    );
  }
  return (
    <button type="button" className="ops-thumb" onClick={openFull} aria-label={`Open ${item.fileName} (${item.id}) full size`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- object URL of a protected file */}
      {thumb ? <img src={thumb} alt={item.fileName} /> : <span>{item.contentType.startsWith("image/") ? "Loading…" : item.fileName}</span>}
    </button>
  );
}
