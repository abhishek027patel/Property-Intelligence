"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { completeSignIn } from "@/lib/auth/oidc";
import "@/styles/ops.css";

/** Keycloak redirects here after sign-in (Authorization Code + PKCE). */
export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    completeSignIn(new URLSearchParams(window.location.search))
      .then((to) => router.replace(to))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Sign-in failed"));
  }, [router]);
  return (
    <div className="ops-root">
      <main className="ops-page ops-signin">
        {error ? (
          <>
            <h1>Sign-in did not complete</h1>
            <p className="ops-message ops-message--bad" role="alert">{error}</p>
            <Link className="ops-button ops-link-button" href="/">Try again</Link>
          </>
        ) : (
          <p className="ops-muted">Signing you in…</p>
        )}
      </main>
    </div>
  );
}
