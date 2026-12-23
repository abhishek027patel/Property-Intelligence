"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usingApi } from "@/lib/config";
import { signIn, signOut, useWho } from "@/lib/session";

export function Brand() {
  return (
    <Link className="st-brand" prefetch={false} href="/">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#22D3EE" strokeWidth="1.8" strokeLinejoin="round">
        <path d="M3 11 12 4l9 7v9H3zM9 20v-6h6v6" />
      </svg>
      Design Studio
    </Link>
  );
}

export function SampleNotice() {
  if (usingApi) return null;
  return (
    <p className="st-sample" role="note">
      <span className="sample-tag">SAMPLE MODE</span> Designs stay in this browser tab only and are gone when you reload.
    </p>
  );
}

export default function Top({ children, returnTo }: { children?: ReactNode; returnTo: string }) {
  const who = useWho();
  return (
    <header className="st-top">
      <Brand />
      {children}
      <div className="st-who">
        <span>{who.name}</span>
        {who.canSignIn && !who.loading && (
          <button type="button" className="st-link" onClick={() => void (who.signedIn ? signOut() : signIn(returnTo))}>
            {who.signedIn ? "Sign out" : "Sign in"}
          </button>
        )}
      </div>
    </header>
  );
}
