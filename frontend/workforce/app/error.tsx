"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportClientError } from "@pi/web-auth/client-errors";

/** A page that failed to render: says so plainly, offers a retry and a way home, and reports the error (no personal data). */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError("workforce", "render", error), [error]);
  return (
    <main role="alert" style={{ minHeight: "60vh", display: "grid", placeItems: "center", padding: "48px 24px" }}>
      <div style={{ maxWidth: 520 }}>
        <h1 style={{ margin: "0 0 12px", fontSize: 28, fontWeight: 500 }}>This page could not be shown</h1>
        <p style={{ margin: "0 0 24px", fontSize: 15, lineHeight: 1.6 }}>
          Something went wrong on our side. Your information is safe. Try again, and if it keeps happening, contact support
          {error.digest ? <> with reference <code>{error.digest}</code></> : null}.
        </p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 18px", fontSize: 14, cursor: "pointer" }}>
            Try again
          </button>
          <Link href="/" style={{ minHeight: 44, display: "inline-flex", alignItems: "center", padding: "0 6px", fontSize: 14 }}>
            Go to the homepage
          </Link>
        </div>
      </div>
    </main>
  );
}
