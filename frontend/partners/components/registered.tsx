"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useApi } from "@/lib/api";
import { SAMPLE_VENDOR } from "@/lib/sample";
import type { VendorView } from "@/lib/types";

/** Renders its children with the vendor's profile, or asks the vendor to register their business first. */
export default function Registered({ children }: { children: (vendor: VendorView, reload: () => void) => ReactNode }) {
  const me = useApi<VendorView>("/v1/partner/me", SAMPLE_VENDOR);
  if (me.loading) return <p className="pp-muted" role="status">Loading your business profile…</p>;
  if (me.error?.status === 404) {
    return (
      <section className="pp-panel">
        <h1 className="pp-title">Register your business</h1>
        <p className="pp-lede">Tell us what work you do and where. Our team checks every business before it receives quote requests.</p>
        <div className="pp-actions" style={{ marginTop: 20 }}>
          <Link className="pp-button" href="/register">
            Register your business
          </Link>
        </div>
      </section>
    );
  }
  if (me.error || !me.data) return <p className="pp-alert" role="alert">{me.error?.message ?? "Could not load your profile."}</p>;
  return <>{children(me.data, me.reload)}</>;
}
