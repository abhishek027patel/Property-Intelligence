"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Layer = { slug: string; label: string; built: boolean; count?: number };

/** Workspace sections (SSOT Phase 4 navigation). Unbuilt sections are shown but not linked. */
export default function WorkspaceRail({
  propertyId,
  evidenceCount,
  documentCount,
  lastUpdated,
  isSample,
}: {
  propertyId: string;
  evidenceCount: number;
  documentCount: number;
  lastUpdated: string;
  isSample: boolean;
}) {
  const pathname = usePathname();
  const layers: Layer[] = [
    { slug: "report", label: "Report", built: true },
    { slug: "evidence", label: "Evidence", built: false, count: evidenceCount },
    { slug: "documents", label: "Documents", built: false, count: documentCount },
    { slug: "costs", label: "Costs", built: false },
    { slug: "passport", label: "Passport", built: false },
    { slug: "transform", label: "Transform", built: false },
    { slug: "assistant", label: "Ask PI", built: false },
  ];

  return (
    <aside className="pi-rail">
      <div className="pi-rail__property">
        <span>PROPERTY / 01</span>
        <strong>{propertyId}</strong>
        <small>Updated {lastUpdated}</small>
      </div>
      <nav aria-label="Property sections">
        {layers.map((layer, index) => {
          const href = `/properties/${propertyId}/${layer.slug}`;
          const active = pathname === href;
          const inner = (
            <>
              <span>0{index + 1}</span>
              <strong>{layer.label}</strong>
              {layer.count !== undefined && <i>{layer.count}</i>}
              {!layer.built && <em>Soon</em>}
            </>
          );
          return layer.built ? (
            <Link
              key={layer.slug}
              href={href}
              className={`pi-rail__item${active ? " is-active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              {inner}
            </Link>
          ) : (
            <span key={layer.slug} className="pi-rail__item is-unavailable" aria-disabled="true">
              {inner}
            </span>
          );
        })}
      </nav>
      <div className="pi-rail__status">
        <i />
        <div>
          <strong>{isSample ? "Sample data" : "Analysis current"}</strong>
          <span>{evidenceCount} evidence items</span>
        </div>
      </div>
    </aside>
  );
}
