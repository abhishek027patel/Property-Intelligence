"use client";

import Link from "next/link";
import Shell from "@/components/shell";
import { signIn, useWho } from "@/lib/session";
import { QUOTE_DISCLOSURE } from "@pi/domain/vendors";

/** Public home: what the portal is, and the way in. */
export default function Home() {
  const who = useWho();
  return (
    <Shell public>
      <section className="pp-hero">
        <div>
          <p className="pp-kicker">Property Intelligence · Partner portal</p>
          <h1 className="pp-title">Quote for work an independent inspection found.</h1>
          <p className="pp-lede">
            Homeowners and buyers get a Property Health Report with evidence for every finding. When they want a repair priced, they can ask up to five
            checked vendors for quotes. This portal is where you receive those requests, send quotes and run the work.
          </p>
        </div>
        <div className="pp-actions">
          {who.signedIn ? (
            <Link className="pp-button" href="/leads">
              Open your leads
            </Link>
          ) : (
            <button type="button" className="pp-button" onClick={() => void signIn("/register")}>
              Sign in or create an account
            </button>
          )}
        </div>
      </section>
      <section className="pp-section" aria-labelledby="how">
        <h2 id="how">How it works</h2>
        <ol className="pp-steps">
          <li>
            <h3>Register and get checked</h3>
            <p>Tell us your trades and cities and upload your GST certificate or trade licence. Our team checks your business before you receive requests.</p>
          </li>
          <li>
            <h3>Receive fair leads</h3>
            <p>Each request goes to up to five eligible vendors in a random order. Nobody can pay to be first.</p>
          </li>
          <li>
            <h3>Quote your own price</h3>
            <p>You see the work, the city and photos the customer chose to share. Their name and contact come only if they choose your quote.</p>
          </li>
          <li>
            <h3>Deliver and build a record</h3>
            <p>Agree milestones, add invoices and completion photos. Work the customer confirms counts towards your track record.</p>
          </li>
        </ol>
      </section>
      <section className="pp-section">
        <p className="pp-note">{QUOTE_DISCLOSURE}</p>
      </section>
    </Shell>
  );
}
