"use client";

import EvidencePhoto from "@/components/workspace/evidence-photo";
import { useState } from "react";
import { useEvidenceDrawer } from "@/components/workspace/evidence-context";
import type { EvidenceKind, EvidenceRecord } from "@pi/domain/property";
import { verificationLabel, verificationShort } from "@pi/domain/trust";
import { formatDateTime } from "@pi/domain/format";
import SectionTitle from "./section-title";

const filters: { label: string; kind: EvidenceKind | "ALL" }[] = [
  { label: "All", kind: "ALL" },
  { label: "Photos", kind: "PHOTO" },
  { label: "Videos", kind: "VIDEO" },
  { label: "Measurements", kind: "MEASUREMENT" },
  { label: "Documents", kind: "DOCUMENT" },
  { label: "AI analysis", kind: "AI_ANALYSIS" },
];

const kindLabel: Record<EvidenceKind, string> = {
  PHOTO: "Photograph",
  VIDEO: "Video",
  MEASUREMENT: "Measurement",
  DOCUMENT: "Document",
  AI_ANALYSIS: "AI analysis",
};

/** Evidence library (SSOT Phase 6). Every item shows who/what stands behind it; AI items are never shown as verified. */
export default function EvidenceView({ evidence, totalCount }: { evidence: EvidenceRecord[]; totalCount: number }) {
  const [kind, setKind] = useState<EvidenceKind | "ALL">("ALL");
  const { openFinding } = useEvidenceDrawer();
  const shown = kind === "ALL" ? evidence : evidence.filter((item) => item.kind === kind);
  const featured = evidence.find((item) => item.reading) ?? evidence[0];

  return (
    <section className="layer-page">
      <SectionTitle
        index={`EVIDENCE / ${totalCount} ITEMS`}
        title="Every claim has a source."
        note="Inspection evidence is kept as captured. Interpretations are versioned separately."
      />

      <div className="evidence-toolbar">
        <div role="group" aria-label="Filter evidence by type">
          {filters.map((filter) => {
            const count = filter.kind === "ALL" ? evidence.length : evidence.filter((e) => e.kind === filter.kind).length;
            return (
              <button
                type="button"
                key={filter.kind}
                className={kind === filter.kind ? "is-active" : ""}
                aria-pressed={kind === filter.kind}
                onClick={() => setKind(filter.kind)}
              >
                {filter.label} {count}
              </button>
            );
          })}
        </div>
        <span className="sample-tag">Showing {evidence.length} of {totalCount} · sample</span>
      </div>

      {featured && (
        <div className="evidence-feature">
          <div className="evidence-feature__visual" aria-hidden="true">
            <span>{featured.id}</span>
            <i />
            {featured.reading && (
              <b>
                {featured.reading.value}
                <small>{featured.reading.label.toUpperCase()}</small>
              </b>
            )}
          </div>
          <article>
            <span>PRIMARY EVIDENCE</span>
            <h2>{featured.caption}</h2>
            <p>
              Captured during the on-site inspection
              {featured.relatedFindingId ? ` and connected to finding ${featured.relatedFindingId}.` : "."}
            </p>
            <dl>
              <div>
                <dt>Captured</dt>
                <dd>{formatDateTime(featured.capturedAt)}</dd>
              </div>
              <div>
                <dt>Location</dt>
                <dd>{featured.location}</dd>
              </div>
              <div>
                <dt>Captured by</dt>
                <dd>{featured.capturedBy}</dd>
              </div>
              <div>
                <dt>Verification</dt>
                <dd>{verificationLabel[featured.verification]}</dd>
              </div>
              <div>
                <dt>Type</dt>
                <dd>{kindLabel[featured.kind]}</dd>
              </div>
            </dl>
            {featured.relatedFindingId && (
              <button type="button" onClick={() => openFinding(featured.relatedFindingId as string)}>
                Open evidence chain →
              </button>
            )}
          </article>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="layer-empty">No {filters.find((f) => f.kind === kind)?.label.toLowerCase()} in this sample.</p>
      ) : (
        <div className="evidence-gallery">
          {shown.map((item, index) => {
            const findingId = item.relatedFindingId;
            return (
              <button
                type="button"
                key={item.id}
                disabled={!findingId}
                onClick={() => findingId && openFinding(findingId)}
                aria-label={`${item.id}, ${item.caption}${findingId ? `, open evidence chain for ${findingId}` : ""}`}
              >
                <div className={`pi-evidence-image evidence-image-${index % 3}${item.kind === "AI_ANALYSIS" ? " is-ai" : ""}`}>
                  <EvidencePhoto path={item.contentPath} alt={`${item.caption} — evidence ${item.id}`} variant="thumb" video={item.kind === "VIDEO"} playable={false} />
                  {!item.contentPath && <span />}
                  <i>{item.id}</i>
                  <b>{verificationShort[item.verification].toUpperCase()}</b>
                </div>
                <footer>
                  <strong>{item.caption}</strong>
                  <span>
                    {kindLabel[item.kind]} · {formatDateTime(item.capturedAt)}
                  </span>
                </footer>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
