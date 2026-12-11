"use client";

import type { ReactNode } from "react";
import { signIn } from "@/lib/auth/oidc";
import { useStaffRole } from "@/lib/auth/roles";

/** With Keycloak configured, nothing in the staff app renders until the user has signed in. */
export default function SignInGate({ children }: { children: ReactNode }) {
  const staff = useStaffRole();
  if (staff.mode === "development" || staff.signedIn) return <>{children}</>;
  if (staff.loading) return <main className="ops-page ops-signin"><p className="ops-muted" role="status">Checking your sign-in…</p></main>;
  return (
    <main className="ops-page ops-signin">
      <p className="ops-kicker">PI · WORKFORCE</p>
      <h1>Staff sign-in</h1>
      <p className="ops-muted">Sign in with your work account. You will be asked for your authenticator app code.</p>
      <button type="button" className="ops-button" onClick={() => void signIn()}>
        Sign in
      </button>
    </main>
  );
}
