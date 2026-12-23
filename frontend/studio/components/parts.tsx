"use client";

import { useEffect, useState, type FormEvent } from "react";
import { partsCsv, type PartsList, type PartsTotal, type PricedLine } from "@pi/domain/design-parts";
import { priceNote } from "@pi/domain/catalog";
import { formatInrRangeFull } from "@pi/domain/trust";
import { designs, errorMessage } from "@/lib/designs";
import { usingApi } from "@/lib/config";

const GROUPS: { kind: PricedLine["kind"]; title: string; about: string | null }[] = [
  { kind: "FURNITURE", title: "To buy or make", about: null },
  { kind: "LIGHT", title: "Lights", about: "The look only, not an electrical plan. Lights have no price here yet." },
  { kind: "SURFACE", title: "Floors and walls, if you redo them", about: "Not part of the total above." },
  { kind: "OWNED", title: "Already yours", about: null },
];

function Total({ total, seen = false }: { total: PartsTotal; /** Some are prices of real products, not estimates. */ seen?: boolean }) {
  if (!total.lines) return null;
  if (!total.range) return <p>No prices yet for these parts. The sizes and quantities are ready to share with a maker.</p>;
  const left = total.lines - total.priced;
  return <p><strong className="st-total">{formatInrRangeFull(total.range)}</strong> {seen ? "in estimates and prices seen at sellers" : "estimate"} for {left ? `${total.priced} of ${total.lines} parts. ${left} ${left === 1 ? "has" : "have"} no price yet and ${left === 1 ? "is" : "are"} not included.` : `all ${total.lines} part${total.lines === 1 ? "" : "s"}.`}</p>;
}

type Props = { designId: string; version: number; title: string };

/** Parts list and indicative cost of the version on screen (SSOT 137.10). Loaded when opened. */
export default function Parts({ designId, version, title }: Props) {
  const [city, setCity] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [found, setFound] = useState<{ key: string; list: PartsList } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const key = `${designId}/${version}/${city ?? ""}`, list = found?.list ?? null;

  useEffect(() => {
    let live = true;
    designs.parts(designId, version, city).then((l) => { if (live) { setFound({ key, list: l }); setProblem(null); } }, (e: unknown) => live && setProblem(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [designId, version, city, key]);

  function changeCity(e: FormEvent) {
    e.preventDefault();
    setCity(typed?.trim() || null);
  }
  function download() {
    if (!list) return;
    const url = URL.createObjectURL(new Blob([partsCsv(list, title, new Date().toLocaleDateString("en-IN", { dateStyle: "medium" }))], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "design"} parts.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      {problem && <p className="st-error" role="alert">{problem}</p>}
      {!list && !problem && <p className="st-muted" role="status">Making the list…</p>}
      {list && (
        <div aria-busy={found?.key !== key}>
          {GROUPS.map((g) => {
            const lines = list.lines.filter((l) => l.kind === g.kind);
            if (!lines.length) return null;
            return (
              <section key={g.kind}>
                <h3>{g.title}</h3>
                {(g.kind === "FURNITURE" || g.kind === "SURFACE") && <Total total={g.kind === "SURFACE" ? list.surfaces : list.furniture} seen={lines.some((l) => l.seen)} />}
                {g.about && <p className="st-muted st-fine">{g.about}</p>}
                <ul>
                  {lines.map((l) => (
                    <li key={l.id}>
                      <div>
                        <strong>{l.unit === "piece" ? `${l.quantity} × ${l.name}` : l.name}</strong>
                        <span>{[l.size ? `${l.size.width} × ${l.size.depth} × ${l.size.height} mm` : l.unit === "piece" ? null : `${l.quantity.toLocaleString("en-IN")} sq ft`, l.finish, l.rooms.length > 3 ? `${l.rooms.length} rooms` : l.rooms.join(", ")].filter(Boolean).join(" · ")}</span>
                        {l.note && <span>{l.note}</span>}
                      </div>
                      {l.kind !== "OWNED" && (l.estimate ? (
                        <details className="st-basis"><summary>{formatInrRangeFull(l.estimate.range)}</summary><p>{l.estimate.basis}</p></details>
                      ) : l.seen ? (
                        <details className="st-basis"><summary>₹{(l.seen.amountInr * l.quantity).toLocaleString("en-IN")}</summary><p>{l.quantity > 1 ? `₹${l.seen.amountInr.toLocaleString("en-IN")} each. ` : ""}{priceNote(l.seen)}{l.seen.seller ? ` Sold by ${l.seen.seller.name}.` : ""}</p></details>
                      ) : <span className="st-noprice">No price yet</span>)}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {!list.lines.length && <p>This design has no parts yet.</p>}
          <p className="st-fine">Estimates are ranges, not quotes. A maker&apos;s quote or the final bill can be different.{list.approximate ? " Some sizes are not measured: confirm on site before ordering." : ""}</p>
          <div className="st-partsbar">
            {usingApi && (
              <form onSubmit={changeCity}>
                <label>City for prices <input value={typed ?? list.city ?? ""} maxLength={60} placeholder="Every city" onChange={(e) => setTyped(e.target.value)} /></label>
                <button type="submit" className="st-link">Use</button>
              </form>
            )}
            <button type="button" className="st-chip" disabled={!list.lines.length} onClick={download}>Download the list (CSV)</button>
          </div>
        </div>
      )}
    </>
  );
}
