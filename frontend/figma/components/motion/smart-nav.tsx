"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { watchNav } from "@pi/web-motion/nav";

/** Navigation bar that hides on scroll down, returns on scroll up, and shows reading progress. */
export default function SmartNav({ className, label, children }: { className: string; label: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = ref.current;
    return element ? watchNav(element) : undefined;
  }, []);

  return (
    <nav ref={ref} className={className} aria-label={label}>
      {children}
      <span className="read-progress" aria-hidden="true" />
    </nav>
  );
}
