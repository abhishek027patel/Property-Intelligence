"use client";

import { useState } from "react";
import { WALLS, type Wall } from "@pi/domain/design";
import { WALL_NAMES } from "@pi/domain/design-editor";
import { Arrow } from "./compass";

/** One arrow to turn until it points north. Loaded when the customer wants to mark it. */
export default function CompassEditor({ north, busy, onSave, onClose }: { north: Wall | undefined; busy: boolean; onSave: (side: Wall) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Wall>(north ?? "N");
  return (
    <div className="st-compass open" role="group" aria-label="Mark where north is">
      <button type="button" className="st-turnnorth" aria-label={`Turn the arrow. North is at the ${WALL_NAMES[draft]} now`} onClick={() => setDraft(WALLS[(WALLS.indexOf(draft) + 1) % 4]!)}><Arrow side={draft} /></button>
      <p><span role="status">North at the <strong>{WALL_NAMES[draft]}</strong> of the plan.</span> Press the arrow to turn it. The compass on your phone can help: stand in a room and see which wall is north.</p>
      <button type="button" className="st-button" disabled={busy || draft === north} onClick={() => { onSave(draft); onClose(); }}>Save</button>
      <button type="button" className="st-link" onClick={onClose}>Cancel</button>
    </div>
  );
}
