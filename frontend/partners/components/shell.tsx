"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { usingApi } from "@/lib/config";
import { signIn, signOut, useWho } from "@/lib/session";

const NAV = [
  { href: "/leads", label: "Leads" },
  { href: "/projects", label: "Projects" },
  { href: "/profile", label: "Business profile" },
];

/** Top bar, the sample-data notice and the sign-in gate for every page except the public home page. */
export default function Shell({ children, public: isPublic = false }: { children: ReactNode; public?: boolean }) {
  const path = usePathname();
  const who = useWho();
  const gated = !isPublic && who.mode === "sign-in" && !who.signedIn;
  return (
    <>
      <a className="sr-only" href="#main">
        Skip to content
      </a>
      <header className="pp-top">
        <Link className="pp-brand" href="/">
          PI · PARTNERS
        </Link>
        {who.signedIn && (
          <nav className="pp-nav" aria-label="Portal">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} aria-current={path.startsWith(n.href) ? "page" : undefined}>
                {n.label}
              </Link>
            ))}
          </nav>
        )}
        <div className="pp-who">
          {who.mode === "development" ? (
            <span>Development vendor</span>
          ) : who.signedIn ? (
            <>
              <span>{who.name}</span>
              <button type="button" className="pp-link" onClick={() => void signOut()}>
                Sign out
              </button>
            </>
          ) : (
            !who.loading && (
              <button type="button" className="pp-link" onClick={() => void signIn(path)}>
                Sign in
              </button>
            )
          )}
        </div>
      </header>
      <main id="main" className="pp-main">
        {!usingApi && (
          <p className="pp-sample" role="note">
            <span className="sample-tag">SAMPLE DATA</span>
            <span>The portal is not connected to the API, so these screens show sample data and changes are not saved.</span>
          </p>
        )}
        {gated ? (
          who.loading ? (
            <p className="pp-muted" role="status">
              Checking your sign-in…
            </p>
          ) : (
            <section className="pp-panel">
              <h1 className="pp-title">Sign in to the partner portal</h1>
              <p className="pp-lede">Use the account you registered your business with.</p>
              <div className="pp-actions" style={{ marginTop: 20 }}>
                <button type="button" className="pp-button" onClick={() => void signIn(path)}>
                  Sign in
                </button>
              </div>
            </section>
          )
        ) : (
          children
        )}
      </main>
    </>
  );
}
