"use client";

import { useEffect, useState } from "react";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { customerApi } from "@/lib/customer/api";

/**
 * A stored evidence photo, loaded with the customer's token (the API allows the owner of a delivered report).
 * Sample evidence has no file, so nothing is drawn and the styled placeholder stays.
 */
export default function EvidencePhoto({ path, alt }: { path?: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!path || !CUSTOMER_ACCOUNTS) return;
    let objectUrl: string | null = null;
    let live = true;
    customerApi
      .file(path)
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
  }, [path]);
  if (!path) return null;
  if (failed) return <small className="pi-evidence-missing">Photo unavailable</small>;
  // eslint-disable-next-line @next/next/no-img-element -- object URL of a protected file
  return url ? <img className="pi-evidence-photo" src={url} alt={alt} /> : null;
}
