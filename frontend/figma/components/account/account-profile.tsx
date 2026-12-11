"use client";

import Link from "next/link";
import { OIDC_ISSUER } from "@/lib/config";
import { customerAuth, useCustomer } from "@/lib/customer/auth";
import { AccountHeader } from "./my-properties";
import SignedOut from "./signed-out";

/**
 * Profile (SSOT 130.16, 131.16). Sign-in, password, two-step verification and active sessions are handled by the identity
 * provider chosen in ADR-004 (Keycloak); this page links to its account console rather than copying those screens.
 */
export default function AccountProfile() {
  const { signedIn, name, email } = useCustomer();
  if (!signedIn) return <SignedOut title="Profile" returnTo="/account/profile" />;
  const accountConsole = OIDC_ISSUER ? `${OIDC_ISSUER}/account` : null;
  return (
    <div className="acct-shell">
      <AccountHeader />
      <main className="acct-page acct-privacy acct-profile">
        <div className="acct-head"><div><p className="acct-kicker">PROFILE</p><h1>Your account</h1></div></div>
        <section className="acct-form" aria-labelledby="profile-details">
          <h2 id="profile-details">Details</h2>
          <dl>
            <dt>Name</dt><dd>{name || "Not set"}</dd>
            <dt>Email</dt><dd>{email ?? "Not set"}</dd>
          </dl>
          <p className="acct-muted">Name and email come from your sign-in account. Bookings keep the details you gave at the time.</p>
        </section>
        <section className="acct-form" aria-labelledby="profile-security">
          <h2 id="profile-security">Sign-in and security</h2>
          <p className="acct-muted">Change your password or email, turn on two-step verification, and see or sign out the devices where you are signed in.</p>
          {accountConsole ? (
            <a className="acct-button acct-button--ghost" href={accountConsole} target="_blank" rel="noreferrer">Manage sign-in and devices ↗</a>
          ) : (
            <p className="acct-muted">Not available in this setup.</p>
          )}
          <button type="button" className="acct-button acct-button--ghost" onClick={() => void customerAuth.signOut()}>Sign out on this device</button>
        </section>
        <section className="acct-form" aria-labelledby="profile-notify">
          <h2 id="profile-notify">Updates we send</h2>
          <p className="acct-muted">
            When email updates are switched on for this service, we email you about each booking: payment received, inspection scheduled, report
            ready, cancellations and refunds. WhatsApp updates go only to bookings where you gave a mobile number and opted in.
          </p>
        </section>
        <section className="acct-form" aria-labelledby="profile-privacy">
          <h2 id="profile-privacy">Your data</h2>
          <p className="acct-muted">Consents, a copy of your data and account deletion are in Privacy &amp; data.</p>
          <Link className="acct-button acct-button--ghost" href="/account/privacy">Privacy &amp; data →</Link>
        </section>
      </main>
    </div>
  );
}
