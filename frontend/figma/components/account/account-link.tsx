"use client";

import Link from "next/link";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { useCustomer } from "@/lib/customer/auth";

/** "My properties" / "Sign in" in the homepage bar — shown only when customer accounts are configured. */
export default function AccountLink() {
  const { signedIn } = useCustomer();
  if (!CUSTOMER_ACCOUNTS) return null;
  return (
    <Link className="acct-nav-link" href="/account">
      {signedIn ? "My properties" : "Sign in"}
    </Link>
  );
}
