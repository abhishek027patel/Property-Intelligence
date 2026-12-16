import type { ReactNode } from "react";

/**
 * A wide table scrolls sideways inside its own region on narrow screens, so the page itself never does.
 * Focusable and labelled, so keyboard users can scroll it too (WCAG 2.1.1).
 */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ops-table-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
