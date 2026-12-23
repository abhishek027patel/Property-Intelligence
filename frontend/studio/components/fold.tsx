"use client";

import { Suspense, useState, type ReactNode } from "react";

/** A section that is closed at first. What is inside is made, and its code loaded, only once it is opened. */
export default function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  return (
    <details className="st-parts" open={open} onToggle={(e) => { setOpen(e.currentTarget.open); if (e.currentTarget.open) setUsed(true); }}>
      <summary>{title}</summary>
      {used && <Suspense fallback={<p className="st-muted" role="status">Loading…</p>}>{children}</Suspense>}
    </details>
  );
}
