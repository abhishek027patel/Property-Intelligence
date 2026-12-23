"use client";

import { lazy, Suspense, useState } from "react";
import { WALLS, type Wall } from "@pi/domain/design";
import { WALL_NAMES } from "@pi/domain/design-editor";

const CompassEditor = lazy(() => import("./compass-editor"));

export const Arrow = ({ side }: { side: Wall }) => (
  <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="#0A0A0A" stroke="#2A2A2A" />
    <g transform={`rotate(${WALLS.indexOf(side) * 90} 20 20)`}>
      <path d="M20 5 L26 21 L20 18 L14 21 Z" fill="#3B82F6" />
      <text x="20" y="32" fill="#FFFFFF" fontSize="12" fontWeight="600" textAnchor="middle" transform={`rotate(${WALLS.indexOf(side) * -90} 20 28)`}>N</text>
    </g>
  </svg>
);

/** Which side of the plan faces north, saved as a new version; the chat understands it too. */
export default function Compass({ north, busy, onSave }: { north: Wall | undefined; busy: boolean; onSave: (side: Wall) => void }) {
  const [open, setOpen] = useState(false);
  if (open) return <Suspense><CompassEditor north={north} busy={busy} onSave={onSave} onClose={() => setOpen(false)} /></Suspense>;
  return (
    <div className="st-compass">
      {north && <Arrow side={north} />}
      {north && <span>North is at the {WALL_NAMES[north]}</span>}
      <button type="button" className="st-link" disabled={busy} onClick={() => setOpen(true)}>{north ? "Change" : "Mark where north is"}</button>
    </div>
  );
}
