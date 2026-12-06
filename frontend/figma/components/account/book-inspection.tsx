"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { PRODUCTS, type OpsJob } from "@pi/domain/operations";
import { formatInr } from "@pi/domain/trust";
import { customerApi, errorText } from "@/lib/customer/api";

const productNames = Object.keys(PRODUCTS) as OpsJob["product"][];

/** Book an inspection for a property the customer added (SSOT 84). Payment is arranged by our team for now. */
export default function BookInspection({ propertyId }: { propertyId: string }) {
  const [product, setProduct] = useState<OpsJob["product"]>("Inspection + Report");
  const [date, setDate] = useState("");
  const [accessContact, setAccessContact] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await customerApi.bookInspection(propertyId, { product, notes, accessContact, preferredDates: date ? [date] : [] });
      setDone(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <section className="acct-form">
        <p className="acct-ok" role="status">Request received for {propertyId}. Our team will contact you to confirm payment and an inspection time.</p>
        <Link className="acct-button" href="/account">Go to my properties →</Link>
      </section>
    );
  }

  return (
    <form className="acct-form" onSubmit={(e) => void submit(e)}>
      <h2>Book an inspection</h2>
      <div className="acct-products" role="radiogroup" aria-label="Product">
        {productNames.map((name) => (
          <button key={name} type="button" role="radio" aria-checked={product === name} className={`acct-product${product === name ? " is-selected" : ""}`} onClick={() => setProduct(name)}>
            <strong>{name}</strong>
            <span>{PRODUCTS[name].description}</span>
            <span>{formatInr(PRODUCTS[name].priceInr)}</span>
          </button>
        ))}
      </div>
      {product === "Inspection + Report" && (
        <>
          <label>
            Preferred date (optional)
            <input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Who gives the inspector access? (optional)
            <input value={accessContact} maxLength={200} onChange={(e) => setAccessContact(e.target.value)} placeholder="For example: seller's agent, society office" />
          </label>
        </>
      )}
      <label>
        Anything we should look at closely? (optional)
        <textarea rows={3} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
      </label>
      {error && <p className="acct-alert" role="alert">{error}</p>}
      <p className="acct-muted">After you request it, you can pay online from My properties if online payment is available; otherwise our team confirms payment with you before the inspection.</p>
      <button type="submit" className="acct-button" disabled={busy}>{busy ? "Sending…" : "Request inspection"}</button>
    </form>
  );
}
