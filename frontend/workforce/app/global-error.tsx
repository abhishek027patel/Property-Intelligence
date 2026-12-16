"use client";

import { useEffect } from "react";
import { reportClientError } from "@pi/web-auth/client-errors";

/** Last resort when the root layout itself fails: a complete page with its own styles (the app's CSS may not have loaded). */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError("workforce", "global", error), [error]);
  return (
    <html lang="en-IN">
      <body style={{ margin: 0, background: "#000000", color: "#FFFFFF", fontFamily: "system-ui, sans-serif" }}>
        <main role="alert" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "48px 24px" }}>
          <div style={{ maxWidth: 520 }}>
            <h1 style={{ margin: "0 0 12px", fontSize: 28, fontWeight: 500 }}>Something went wrong</h1>
            <p style={{ margin: "0 0 24px", color: "#A1A1AA", fontSize: 15, lineHeight: 1.6 }}>
              The site could not load. Please try again in a moment
              {error.digest ? <> (reference <code>{error.digest}</code>)</> : null}.
            </p>
            <button
              type="button"
              onClick={reset}
              style={{ minHeight: 44, padding: "0 18px", border: 0, background: "#FFFFFF", color: "#000000", fontSize: 14, cursor: "pointer" }}
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
