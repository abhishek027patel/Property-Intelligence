"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { customerAuth } from "@/lib/customer/auth";
import "@/styles/account.css";

/** Keycloak returns here after sign-in (Authorization Code + PKCE). */
export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    customerAuth
      .completeSignIn(new URLSearchParams(window.location.search))
      .then((to) => router.replace(to))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Sign-in failed"));
  }, [router]);
  return (
    <main className="acct-page acct-narrow">
      {error ? (
        <>
          <h1>Sign-in did not complete</h1>
          <p className="acct-alert" role="alert">{error}</p>
          <a className="acct-button" href="/account">Try again</a>
        </>
      ) : (
        <p className="acct-muted">Signing you in…</p>
      )}
    </main>
  );
}
