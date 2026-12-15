import type { ReactNode } from "react";

// Re-mounted on every navigation, so each page fades in instead of appearing abruptly (styles/motion.css).
export default function Template({ children }: { children: ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
