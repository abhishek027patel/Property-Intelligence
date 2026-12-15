"use client";

import { useState } from "react";
import { PHOTO_NOTE_LABEL } from "@pi/domain/ai-photo-check";
import { api, ApiError } from "@/lib/api/client";
import type { JobEvidence } from "@/lib/evidence/evidence";

const quality: Record<string, string> = { usable: "usable", blurry: "blurry", "too-dark": "too dark", "not-the-property": "not the property" };
const fit: Record<string, string> = { yes: "fits the item", no: "may not fit the item", unclear: "fit unclear" };

/** The staff-only AI note under a photo, and the button that asks for one (QA). Never changes verification. */
export default function PhotoNote({ item, canCheck, onUpdated }: { item: JobEvidence; canCheck: boolean; onUpdated: (next: JobEvidence) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photo = item.contentType === "image/jpeg" || item.contentType === "image/png";
  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api<JobEvidence>(`/v1/admin/evidence/${encodeURIComponent(item.id)}/ai-check`, { method: "POST" });
      onUpdated(data);
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const note = item.aiNote;
  return (
    <div className="photo-note">
      {note && (
        <p className={note.matchesItem === "no" || note.quality !== "usable" ? "photo-note__text photo-note__text--flag" : "photo-note__text"}>
          <span className="ai-review__flag">{PHOTO_NOTE_LABEL}</span> {note.description} <em>({fit[note.matchesItem]}, {quality[note.quality]})</em>
        </p>
      )}
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      {canCheck && photo && (
        <button type="button" className="ops-button ops-button--small ops-button--ghost" disabled={busy} onClick={() => void check()}>
          {busy ? "Checking…" : note ? "Check again" : "AI check"}
        </button>
      )}
    </div>
  );
}
