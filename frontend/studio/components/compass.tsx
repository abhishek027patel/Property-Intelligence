"use client";

import { useState } from "react";
import { WALLS, type Wall } from "@pi/domain/design";
import { WALL_NAMES } from "@pi/domain/design-editor";

const Arrow = ({ side }: { side: Wall }) => (
  <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#0A0A0A" stroke="#2A2A2A" />
    <g transform={`rotate(${WALLS.indexOf(side) * 90} 20 20)`}>
      <path d="M20 5 L26 21 L20 18 L14 21 Z" fill="#3B82F6" />
      <text x="20" y="32" fill="#FFFFFF" fontSize="12" fontWeight="600" textAnchor="middle" transform={`rotate(${WALLS.indexOf(side) * -90} 20 28)`}>N</text>
    </g>
  </svg>
);

/** Which side of the plan faces north. One arrow to turn, saved as a new version; the chat understands it too. */
export default function Compass({ north, busy, onSave }: { north: Wall | undefined; busy: boolean; onSave: (side: Wall) => void }) {
  const [draft, setDraft] = useState<Wall | null>(null);
  if (!draft) {
    return (
      <div className="st-compass">
        {north && <Arrow side={north} />}
        {north && <span>North is at the {WALL_NAMES[north]}</span>}
        <button type="button" className="st-link" disabled={busy} onClick={() => setDraft(north ?? "N")}>{north ? "Change" : "Mark where north is"}</button>
      </div>
    );
  }
  return (
    <div className="st-compass open" role="group" aria-label="Mark where north is">
      <button type="button" className="st-turnnorth" aria-label={`Turn the arrow. North is at the ${WALL_NAMES[draft]} now`} onClick={() => setDraft(WALLS[(WALLS.indexOf(draft) + 1) % 4]!)}><Arrow side={draft} /></button>
      <p><span role="status">North at the <strong>{WALL_NAMES[draft]}</strong> of the plan.</span> Press the arrow to turn it. The compass on your phone can help: stand in a room and see which wall is north.</p>
      <button type="button" className="st-button" disabled={busy || draft === north} onClick={() => { onSave(draft); setDraft(null); }}>Save</button>
      <button type="button" className="st-link" onClick={() => setDraft(null)}>Cancel</button>
    </div>
  );
}
