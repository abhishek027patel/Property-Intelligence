"use client";

import { useState, type ReactNode } from "react";
import Brand from "@/components/ui/brand";
import Eyebrow from "@/components/ui/eyebrow";
import DownloadReport from "@/components/workspace/download-report";
import type { PropertyWorkspace } from "@pi/domain/property";
import { EvidenceDrawerProvider } from "./evidence-context";
import IntelligencePanel from "./intelligence-panel";
import WorkspaceRail from "./workspace-rail";

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(
    new Date(iso),
  );
}

/** Property workspace layout from the approved Figma design: top bar, section rail, content, property brief. */
export default function WorkspaceShell({ workspace, children }: { workspace: PropertyWorkspace; children: ReactNode }) {
  const [briefOpen, setBriefOpen] = useState(false);
  const { property, report, isSample } = workspace;

  return (
    <EvidenceDrawerProvider findings={report.findings}>
      <div className="pi-os">
        <header className="pi-topbar">
          <Brand />
          <div className="pi-property-switcher">
            <span>ACTIVE PROPERTY</span>
            <strong>
              {property.title} · {property.location.split(",")[0]}
            </strong>
          </div>
          <div className="pi-top-actions">
            <button type="button" disabled title="Sharing arrives with Passport permissions">
              Share
            </button>
            <button type="button" disabled title="PDF export is not built yet">
              Download report
            </button>
          </div>
        </header>

        <WorkspaceRail
          propertyId={property.id}
          evidenceCount={report.evidenceCount}
          documentCount={report.documentCount}
          lastUpdated={formatDate(workspace.lastUpdated)}
          isSample={isSample}
        />

        <main className="pi-workspace report-workspace layer-report">
          <div className="pi-mobile-context">
            <span>{property.id}</span>
            <button type="button" aria-expanded={briefOpen} onClick={() => setBriefOpen((open) => !open)}>
              Property brief {briefOpen ? "−" : "+"}
            </button>
          </div>
          <header className="pi-object-header">
            <div>
              <Eyebrow>Active property</Eyebrow>
              <h1>{property.title}</h1>
              <p>
                {property.location} · Report issued {formatDate(report.issuedAt)}
              </p>
            </div>
            <div className="pi-object-id">
              <span>PROPERTY ID</span>
              <strong>{property.id}</strong>
              {isSample && <i>SAMPLE DATA</i>}
              {!isSample && <DownloadReport propertyId={property.id} />}
            </div>
          </header>
          {children}
        </main>

        <IntelligencePanel report={report} isSample={isSample} open={briefOpen} />
      </div>
    </EvidenceDrawerProvider>
  );
}
