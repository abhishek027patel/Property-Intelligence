"use client";

import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { customerAuth, useCustomer } from "@/lib/customer/auth";
import { AccountHeader } from "./my-properties";

/** Shown on account pages when accounts are off or nobody is signed in. */
export default function SignedOut({ title, returnTo }: { title: string; returnTo: string }) {
  const { loading } = useCustomer();
  return (
    <div className="acct-shell">
      <AccountHeader />
      <main className="acct-page acct-narrow">
        <h1>{title}</h1>
        {loading ? (
          <p className="acct-muted" role="status">Checking your sign-in…</p>
        ) : CUSTOMER_ACCOUNTS ? (
          <button type="button" className="acct-button" onClick={() => void customerAuth.signIn(returnTo)}>Sign in</button>
        ) : (
          <p className="acct-muted">Accounts are not open yet.</p>
        )}
      </main>
    </div>
  );
}
