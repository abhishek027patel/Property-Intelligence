"use client";

import Link from "next/link";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { customerAuth, useCustomer } from "@/lib/customer/auth";
import BookInspection from "./book-inspection";
import { AccountHeader } from "./my-properties";

/** /properties/new?book=<id>: booking for a property the customer already added. */
export default function BookPage({ propertyId }: { propertyId: string }) {
  const { signedIn } = useCustomer();
  return (
    <div className="acct-shell">
      <AccountHeader />
      <main className="acct-page acct-narrow">
        <Link href="/account" className="acct-muted">← My properties</Link>
        <p className="acct-kicker">{propertyId}</p>
        {!CUSTOMER_ACCOUNTS ? (
          <p className="acct-muted">Accounts are not open yet.</p>
        ) : signedIn ? (
          <BookInspection propertyId={propertyId} />
        ) : (
          <button type="button" className="acct-button" onClick={() => void customerAuth.signIn(`/properties/new?book=${encodeURIComponent(propertyId)}`)}>Sign in to book</button>
        )}
      </main>
    </div>
  );
}
