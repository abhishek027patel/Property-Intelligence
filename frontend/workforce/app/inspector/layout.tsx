import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@/styles/inspector.css";

export const metadata: Metadata = { title: "Inspector — Property Intelligence" };
export const viewport: Viewport = { themeColor: "#000000", colorScheme: "dark" };

/** Inspector field app (SSOT Phase 18). Mobile-first; works offline using on-device storage. */
export default function InspectorLayout({ children }: { children: ReactNode }) {
  return <div className="insp-root">{children}</div>;
}
