"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { PropertyWorkspace } from "@pi/domain/property";
import { customerAuth, useCustomer } from "@/lib/customer/auth";
import { ApiError, customerApi, errorText } from "@/lib/customer/api";
import { renderSection, type SectionName } from "@/lib/workspace/sections";
import WorkspaceShell from "./workspace-shell";
import "@/styles/account.css";

const Ctx = createContext<PropertyWorkspace | null>(null);

/** A customer's own property report, loaded in the browser with their token (the API checks ownership). */
export function RemoteWorkspace({ propertyId, children }: { propertyId: string; children: ReactNode }) {
  const { signedIn } = useCustomer();
  const [workspace, setWorkspace] = useState<PropertyWorkspace | null>(null);
  const [error, setError] = useState<{ text: string; notReady: boolean } | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    customerApi
      .workspace(propertyId)
      .then(setWorkspace)
      .catch((e: unknown) => setError({ text: errorText(e), notReady: e instanceof ApiError && e.status === 404 }));
  }, [propertyId, signedIn]);

  if (!signedIn) {
    return (
      <main className="acct-page acct-narrow">
        <p className="acct-kicker">{propertyId}</p>
        <h1>Sign in to open this report</h1>
        <button type="button" className="acct-button" onClick={() => void customerAuth.signIn(window.location.pathname)}>Sign in</button>
      </main>
    );
  }
  if (error) {
    return (
      <main className="acct-page acct-narrow">
        <p className="acct-kicker">{propertyId}</p>
        <h1>{error.notReady ? "The report is not ready yet" : "Could not open the report"}</h1>
        <p className="acct-muted">{error.notReady ? "We will show it here once the inspection report is approved and delivered." : error.text}</p>
        <Link className="acct-button" href="/account">My properties →</Link>
      </main>
    );
  }
  if (!workspace) return <main className="acct-page acct-narrow"><p className="acct-muted">Loading report…</p></main>;
  return (
    <Ctx.Provider value={workspace}>
      <WorkspaceShell workspace={workspace}>{children}</WorkspaceShell>
    </Ctx.Provider>
  );
}

export function RemoteSection({ section }: { section: SectionName }) {
  const workspace = useContext(Ctx);
  return workspace ? renderSection(section, workspace) : null;
}
