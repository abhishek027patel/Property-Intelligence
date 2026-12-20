"use client";

import EvidencePhoto from "./evidence-photo";
import { useEffect, useRef } from "react";
import type { EvidenceKind, Finding } from "@pi/domain/property";
import { confidenceLabel, verificationShort } from "@pi/domain/trust";

const kindLabel: Record<EvidenceKind, string> = {
  PHOTO: "Inspector photograph",
  VIDEO: "Inspector video",
  MEASUREMENT: "Measurement",
  DOCUMENT: "Property document",
  AI_ANALYSIS: "AI analysis",
};

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(iso));
}

/** Evidence chain for one finding: items, their verification level, and how the conclusion was reached. */
export default function EvidenceDrawer({ finding, onClose }: { finding: Finding; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const titleId = `evidence-drawer-${finding.id}`;

  return (
    <div className="pi-drawer-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside
        className="pi-evidence-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header>
          <div>
            <span>EVIDENCE / {finding.id}</span>
            <strong id={titleId}>{finding.title}</strong>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close evidence">
            ×
          </button>
        </header>
        <div className="pi-drawer-context">
          <span>{finding.location}</span>
          <div>
            <strong>{finding.evidence.length} connected items</strong>
            <i>{confidenceLabel[finding.confidence.band]}</i>
          </div>
        </div>
        <div className="pi-evidence-grid">
          {finding.evidence.map((item, index) => (
            <article key={item.id}>
              <div className={`pi-evidence-image evidence-image-${index % 3}`}>
                <EvidencePhoto path={item.contentPath} alt={`${item.caption} — evidence ${item.id}`} variant="full" video={item.kind === "VIDEO"} />
                {!item.contentPath && <span />}
                <i>{item.id}</i>
                <b>{verificationShort[item.verification].toUpperCase()}</b>
              </div>
              <footer>
                <strong>{kindLabel[item.kind]}</strong>
                <span>
                  {formatTime(item.capturedAt)} · {item.capturedBy}
                </span>
              </footer>
            </article>
          ))}
        </div>
        <section className="pi-evidence-chain">
          <span>HOW THIS CONCLUSION WAS REACHED</span>
          {finding.conclusionChain.map((step, index) => (
            <div key={`${step.label}-${index}`}>
              <i>0{index + 1}</i>
              <p>
                <strong>{step.label}</strong>
                {step.text}
              </p>
            </div>
          ))}
        </section>
        <footer>
          <span>
            <i /> {confidenceLabel[finding.confidence.band]} · {finding.confidence.basis}
          </span>
          <button type="button" disabled title="Available when evidence storage is connected">
            Download evidence set
          </button>
        </footer>
      </aside>
    </div>
  );
}
