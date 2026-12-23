"use client";

import { useEffect, useRef } from "react";
import { LOOK_PARTS, photoColourName, photoLook, photoStyleOps } from "@pi/domain/design-photo";
import type { DesignData, DesignPatchOp } from "@pi/domain/design";
import type { Photo } from "@/lib/photo";

/** What was read from a style photo, before anything changes. */
export default function PhotoLookCard({ photo, message, data, busy, past, onUse }: { photo: Photo; message: string; data: DesignData; busy: boolean; past: boolean; onUse: (ops: DesignPatchOp[], summary: string) => void }) {
  const look = photoLook(photo.colours), use = useRef<HTMLButtonElement>(null);
  // This card arrives after the chat has scrolled.
  useEffect(() => use.current?.scrollIntoView({ block: "nearest" }), []);
  if (!look) return <p>I could not read any colours from this picture. Try another one.</p>;
  return (
    <>
      <p>These are the main colours I see. I read colours, not materials or shapes.</p>
      <ul className="st-look-parts">
        {LOOK_PARTS.flatMap(([k, name]) => (look[k] ? [<li key={k}><span className="st-offer-colour" aria-hidden="true" style={{ background: look[k]! }} />{name}: {photoColourName(look[k]!)}</li>] : []))}
      </ul>
      <button ref={use} type="button" className="st-chip" disabled={busy || past} onClick={() => { const { ops, summary } = photoStyleOps(data, look, message); onUse(ops, summary); }}>Use these colours</button>
      <p className="st-fine">If one is wrong, use them and then correct it here, for example “white walls in the living room”.</p>
    </>
  );
}
