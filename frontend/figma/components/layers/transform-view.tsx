"use client";

import { useState } from "react";
import { OpenEvidenceButton } from "@/components/workspace/evidence-context";
import type { TransformationScope } from "@/lib/domain/property";
import { confidenceLabel, formatInrRange } from "@/lib/domain/trust";
import SectionTitle from "./section-title";

/** Only the kitchen has a sample visualization. */
const visualByRoom: Record<string, { src: string; alt: string } | undefined> = {
  Kitchen: { src: "/kitchen-transformation.jpg", alt: "Current kitchen beside a conceptual renovated kitchen" },
};

/** Transformation (SSOT 17, Phase 9): scope grounded in condition. Visuals are conceptual, never construction drawings. */
export default function TransformView({ scopes }: { scopes: TransformationScope[] }) {
  const [room, setRoom] = useState(scopes[0]?.room ?? "");
  const [position, setPosition] = useState(52);
  const scope = scopes.find((s) => s.room === room) ?? scopes[0];
  if (!scope) return <p className="layer-empty">No transformation scopes yet.</p>;
  const visual = visualByRoom[scope.room];

  return (
    <section className="layer-page">
      <SectionTitle
        index="TRANSFORMATION"
        title="See what this property could become."
        note="Scopes start from the property's condition. Previews are conceptual; structural changes need a qualified professional."
      />

      <div className="transform-controls">
        <div role="group" aria-label="Room">
          <span>ROOM</span>
          {scopes.map((s) => (
            <button
              type="button"
              key={s.room}
              className={s.room === scope.room ? "is-active" : ""}
              aria-pressed={s.room === scope.room}
              onClick={() => setRoom(s.room)}
            >
              {s.room}
            </button>
          ))}
        </div>
        <p className="layer-note">Style and budget exploration arrives with the AI Designer.</p>
      </div>

      {visual ? (
        <div className="transform-visual">
          {/* eslint-disable-next-line @next/next/no-img-element -- static sample asset, sized by CSS */}
          <img src={visual.src} alt={visual.alt} />
          <div className="transform-mask" style={{ width: `${100 - position}%` }} />
          <i style={{ left: `${position}%` }} aria-hidden="true">
            <b>↔</b>
          </i>
          <span className="transform-current">CURRENT</span>
          <span className="transform-potential">CONCEPTUAL · AI VISUALIZATION</span>
          <input
            aria-label="Compare current and conceptual kitchen"
            type="range"
            min={5}
            max={95}
            value={position}
            onChange={(event) => setPosition(Number(event.target.value))}
          />
        </div>
      ) : (
        <div className="transform-placeholder">
          <span>NO VISUALIZATION YET</span>
          <p>A conceptual preview for the {scope.room.toLowerCase()} can be generated once the prerequisite work is confirmed.</p>
        </div>
      )}

      <div className="transform-brief">
        <div>
          <span>{scope.room.toUpperCase()} / SUGGESTED SCOPE</span>
          <h2>{scope.headline}</h2>
          <p>{scope.description}</p>
          {scope.prerequisite && (
            <p className="transform-prerequisite">
              <b>First:</b> {scope.prerequisite}{" "}
              {scope.linkedFindingId && (
                <OpenEvidenceButton findingId={scope.linkedFindingId} className="inline-link">
                  View {scope.linkedFindingId} →
                </OpenEvidenceButton>
              )}
            </p>
          )}
        </div>
        <dl>
          <div>
            <dt>Estimated cost</dt>
            <dd>{formatInrRange(scope.estimate)}</dd>
          </div>
          <div>
            <dt>Timeline</dt>
            <dd>{scope.timeline}</dd>
          </div>
          <div>
            <dt>Scope confidence</dt>
            <dd title={scope.scopeConfidence.basis}>
              {confidenceLabel[scope.scopeConfidence.band]} · {scope.scopeConfidence.basis}
            </dd>
          </div>
        </dl>
      </div>

      <div className="transform-plan">
        {scope.steps.map((step, index) => (
          <article key={step.title}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
            <em className={`step-status step-status--${step.status === "Ready" ? "ready" : step.status === "Needs input" ? "input" : "later"}`}>
              {step.status}
            </em>
          </article>
        ))}
      </div>
    </section>
  );
}
