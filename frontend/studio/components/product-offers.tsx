"use client";

import { useEffect, useRef, useState } from "react";
import { colourGap, priceNote, type ShownProduct } from "@pi/domain/catalog";
import { chooseProduct, productOffers, type ProductAsk } from "@pi/domain/design-products";
import type { DesignData, DesignPatchOp } from "@pi/domain/design";
import { errorMessage } from "@/lib/designs";
import { findProducts } from "@/lib/products";

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const FIRST = 6;
type Props = { ask: ProductAsk; data: DesignData; busy: boolean; /** Shown for an older version of the design: look, but do not choose. */ past: boolean; onChoose: (ops: DesignPatchOp[], summary: string, notes: string) => void };

/** The variant nearest to the colour asked for, or the first. */
const nearest = (colour: string | null | undefined) => (p: ShownProduct) => (colour ? [...p.variants].sort((a, b) => colourGap(a.colour, colour) - colourGap(b.colour, colour))[0]! : p.variants[0]!).id;

/** Real products as cards in the chat. Only those that fit the design as it is now, in the catalogue's order: fit, price, name. */
export default function ProductOffers({ ask, data, busy, past, onChoose }: Props) {
  const [found, setFound] = useState<ShownProduct[] | null>(null), [problem, setProblem] = useState<string | null>(null), [picked, setPicked] = useState<Record<string, string>>({}), [all, setAll] = useState(false), top = useRef<HTMLParagraphElement>(null);
  // The answer arrives after the chat has scrolled.
  useEffect(() => { if (found) top.current?.scrollIntoView({ block: "nearest" }); }, [found]);
  useEffect(() => {
    let live = true;
    Promise.all(ask.searches.map(findProducts)).then((r) => live && setFound(r.flat()), (e: unknown) => live && setProblem(errorMessage(e)));
    return () => { live = false; };
  }, [ask]);
  if (problem) return <p className="st-error" role="alert">{problem}</p>;
  if (!found) return <p className="st-muted" role="status">Looking in the catalogue…</p>;
  const { offers, tooBig } = productOffers(data, ask, found, nearest(ask.searches[0]?.colour)), shown = all ? offers : offers.slice(0, FIRST);
  if (!offers.length)
    return <p>{tooBig ? `${tooBig === 1 ? "One real product matches, but it does" : `${tooBig} real products match, but they do`} not fit there. Try making space, or another room.` : `There is no real ${ask.name} in the catalogue for that yet. I can still design with a plain one of any size.`}</p>;
  return (
    <>
      <p ref={top}>{offers.length === 1 ? "One real product fits" : `${offers.length} real products fit`}{tooBig ? `; ${tooBig} more ${tooBig === 1 ? "is" : "are"} too big` : ""}. Best use of the space first, then price. Nobody pays to be shown.</p>
      <ul className="st-offers">
        {shown.map(({ product: p, variantId }) => {
          const chosen = picked[p.id] ?? variantId;
          return (
            <li key={p.id}>
              <span className="st-offer-colour" aria-hidden="true" style={{ background: p.variants.find((v) => v.id === chosen)?.colour }} />
              <div>
                <strong>{p.brand ? `${p.brand} ` : ""}{p.name}</strong>
                <span>{p.width.toLocaleString("en-IN")} × {p.depth.toLocaleString("en-IN")} × {p.height.toLocaleString("en-IN")} mm</span>
                {p.price ? <span title={priceNote(p.price)}><b>{inr(p.price.amountInr)}</b> seen {p.price.checkedOn}{p.price.city ? `, ${p.price.city}` : ""}. Not a quote.</span> : <span>No current price</span>}
                {!p.model && <span>Shown in 3D as a plain shape</span>}
              </div>
              <div className="st-offer-do">
                {p.variants.length > 1 && <select aria-label={`Colour of ${p.name}`} value={chosen} disabled={past} onChange={(e) => setPicked({ ...picked, [p.id]: e.target.value })}>{p.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>}
                <button type="button" className="st-chip" disabled={busy || past} aria-label={`Use ${p.name}`} onClick={() => { const c = chooseProduct(data, p, chosen, ask); if ("problem" in c) setProblem(c.problem); else onChoose(c.ops, c.done, c.notes); }}>Use this</button>
              </div>
            </li>
          );
        })}
      </ul>
      {offers.length > shown.length && <button type="button" className="st-link" onClick={() => setAll(true)}>Show {offers.length - shown.length} more</button>}
    </>
  );
}
