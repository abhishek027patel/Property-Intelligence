"use client";

import { priceNote, type ShownProduct } from "@pi/domain/catalog";
import type { DesignData } from "@pi/domain/design";

/** The real products in this design: where the price comes from, who sells them, and the credit a 3D model's licence asks for. */
export default function ProductList({ data, products }: { data: DesignData; products: readonly ShownProduct[] | null }) {
  const used = data.items.filter((i) => i.product);
  return (
    <section>
      <h2>Real products</h2>
      <ul>
        {used.map((i) => {
          const p = products?.find((x) => x.id === i.product!.id);
          return (
            <li key={i.id}>
              <strong>{p?.brand ? `${p.brand} ` : ""}{i.name}</strong>, {data.rooms.find((r) => r.id === i.roomId)?.name}
              <small>{i.width} × {i.depth} × {i.height} mm{i.finish ? `, ${i.finish.toLowerCase()}` : ""}</small>
              {products && !p && <small>No longer offered in the catalogue. Its size stays in your design.</small>}
              {p && <small>{p.price ? `₹${p.price.amountInr.toLocaleString("en-IN")}. ${priceNote(p.price)}` : "No current price."}</small>}
              {p?.seller && <small>{p.seller.url ? <a className="st-link" href={p.seller.url} target="_blank" rel="noopener noreferrer nofollow">Sold by {p.seller.name}</a> : `Sold by ${p.seller.name}`}</small>}
              {p?.model && p.credit && <small>{p.credit}</small>}
            </li>
          );
        })}
      </ul>
      <p className="st-fine">We do not sell furniture. Check the size, colour and price with the seller before you buy.</p>
    </section>
  );
}
