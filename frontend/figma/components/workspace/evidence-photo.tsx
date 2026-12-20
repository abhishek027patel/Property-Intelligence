"use client";

import { useEffect, useState } from "react";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { customerApi } from "@/lib/customer/api";

/**
 * A stored evidence photo or video, loaded with the customer's token (the API allows the owner of a delivered
 * report). Lists ask for the small version; videos load only when the viewer presses play. Sample evidence has no
 * file, so nothing is drawn and the styled placeholder stays.
 */
export default function EvidencePhoto({ path, alt, variant = "full", video = false, playable = true }: { path?: string; alt: string; variant?: "full" | "thumb"; video?: boolean; playable?: boolean }) {
  const [wanted, setWanted] = useState(!video);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!path || !CUSTOMER_ACCOUNTS || !wanted) return;
    let objectUrl: string | null = null;
    let live = true;
    customerApi
      .file(path, video ? "full" : variant)
      .then((blob) => {
        if (!live) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, variant, video, wanted]);
  if (!path) return null;
  if (failed) return <small className="pi-evidence-missing">{video ? "Video unavailable" : "Photo unavailable"}</small>;
  if (video) {
    // Inside another control (the gallery's button), say what it is; it plays in the evidence chain.
    if (!playable) return <small className="pi-evidence-missing">Video</small>;
    if (!wanted) return <button type="button" className="pi-evidence-play" onClick={() => setWanted(true)} aria-label={`Play video: ${alt}`}>Play video</button>;
    // eslint-disable-next-line jsx-a11y/media-has-caption -- inspection evidence clip with no speech; the finding text beside it describes what it shows
    return url ? <video className="pi-evidence-photo" src={url} controls preload="metadata" aria-label={alt} /> : <small className="pi-evidence-missing">Loading video…</small>;
  }
  // eslint-disable-next-line @next/next/no-img-element -- object URL of a protected file
  return url ? <img className="pi-evidence-photo" src={url} alt={alt} /> : null;
}
