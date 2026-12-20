"use client";

import { useState } from "react";
import type { PassportEvent, PropertyDocument, PropertySummary, RecordVerification } from "@pi/domain/property";
import PassportEntryForm from "./passport-entry-form";
import { PassportCorrections, PassportShares } from "./passport-sharing";
import { formatInr } from "@pi/domain/trust";
import { formatDate, formatYear } from "@pi/domain/format";
import SectionTitle from "./section-title";

const verificationText: Record<RecordVerification, string> = {
  OWNER_REPORTED: "Owner-reported · not verified",
  DOCUMENT_RECORDED: "Document on record",
  INSPECTOR_OBSERVED: "Inspector observed",
  PROFESSIONALLY_VERIFIED: "Professionally verified",
};

/** Property Passport (SSOT 12, Phase 8): a structured, evidence-linked record — not a title certificate. */
export default function PassportView({
  property,
  events,
  stats,
  isSample,
  documents = [],
  onChanged,
}: {
  property: PropertySummary;
  events: PassportEvent[];
  stats: { label: string; value: string }[];
  isSample: boolean;
  /** The property's uploaded documents, to attach to owner entries. */
  documents?: PropertyDocument[];
  /** Customer reports: reloads the workspace after an owner entry changes. Absent for the sample. */
  onChanged?: () => void;
}) {
  const [selected, setSelected] = useState(events[events.length - 1]?.id ?? "");

  return (
    <section className="layer-page passport-page">
      <SectionTitle
        index="PROPERTY PASSPORT"
        title="A living record of the property."
        note="One identity, kept through every decision and change. History before our involvement may be incomplete."
      />

      <div className="passport-identity">
        <header>
          <span>PI</span>
          <i>{isSample ? "SAMPLE PASSPORT" : "PASSPORT"}</i>
        </header>
        <div>
          <span>PROPERTY PASSPORT</span>
          <h2>{property.id}</h2>
          <p>
            {property.title} · {property.location}
          </p>
        </div>
        <footer>
          {stats.map((stat) => (
            <span key={stat.label}>
              <small>{stat.label}</small>
              <strong>{stat.value}</strong>
            </span>
          ))}
        </footer>
      </div>

      <div className="passport-timeline">
        {events.map((event, index) => {
          const open = selected === event.id;
          return (
            <button
              type="button"
              key={event.id}
              className={open ? "is-active" : ""}
              aria-expanded={open}
              onClick={() => setSelected(event.id)}
            >
              <span>{formatYear(event.date)}</span>
              <i />
              <div>
                <small>
                  {event.kind.toUpperCase()} / {String(index + 1).padStart(2, "0")}
                </small>
                <strong>{event.title}</strong>
                {open && (
                  <section>
                    <p>
                      <b>Date</b>
                      {formatDate(event.date)}
                    </p>
                    <p>
                      <b>Verification</b>
                      {verificationText[event.verification]}
                    </p>
                    <p>
                      <b>Provider</b>
                      {event.provider ?? "Not recorded"}
                    </p>
                    <p>
                      <b>Actual cost</b>
                      {event.actualCost !== null ? `${formatInr(event.actualCost)} (${event.verification === "OWNER_REPORTED" ? "owner reported" : "per document"})` : "Not recorded"}
                    </p>
                    <p>
                      <b>Documents</b>
                      {event.documents.length ? event.documents.join(", ") : "None"}
                    </p>
                    <p>
                      <b>Evidence</b>
                      {event.evidenceCount ? `${event.evidenceCount} items` : "None"}
                    </p>
                    <p>
                      <b>Warranty</b>
                      {event.warranty ?? "Not applicable"}
                    </p>
                    {event.corrections?.map((c) => (
                      <p key={c.acceptedAt} className="passport-correction">
                        <b>Corrected {formatDate(c.acceptedAt)}</b>
                        {c.text}
                      </p>
                    ))}
                  </section>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {!isSample && onChanged && (
        <>
          <PassportEntryForm propertyId={property.id} documents={documents} ownEntries={events.filter((e) => e.ownerEntry)} onChanged={onChanged} />
          <PassportShares propertyId={property.id} />
          <PassportCorrections propertyId={property.id} events={events} documents={documents} />
        </>
      )}

      <p className="layer-note">
        The Passport records what is known and how it is known. It is not a legal title certificate and does not prove that
        every past event is listed.
      </p>
    </section>
  );
}
