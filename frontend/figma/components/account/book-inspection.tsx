"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { ProductSetting } from "@pi/domain/settings";
import { PRODUCTS, type OpsJob } from "@pi/domain/operations";
import { formatInr } from "@pi/domain/trust";
import { customerApi, errorText } from "@/lib/customer/api";

const fallback: ProductSetting[] = (Object.keys(PRODUCTS) as OpsJob["product"][]).map((name) => ({ name, ...PRODUCTS[name], available: true }));

/** Book an inspection for a property the customer added (SSOT 84). Payment is arranged by our team for now. */
export default function BookInspection({ propertyId }: { propertyId: string }) {
  const [product, setProduct] = useState<OpsJob["product"]>("Inspection + Report");
  const [products, setProducts] = useState<ProductSetting[]>(fallback);
  useEffect(() => {
    customerApi
      .products()
      .then((list) => {
        if (list.length === 0) return;
        setProducts(list);
        if (!list.some((p) => p.name === product)) setProduct(list[0]!.name);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once
  }, []);
  const [date, setDate] = useState("");
  const [accessContact, setAccessContact] = useState("");
  const [notes, setNotes] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState(false);
  // Terms and privacy notice (SSOT 59): asked once per version, recorded with the booking.
  const [policies, setPolicies] = useState<{ needed: boolean; draft: boolean; version: string } | null>(null);
  const [accept, setAccept] = useState(false);
  useEffect(() => {
    customerApi
      .privacy()
      .then((p) => setPolicies({ needed: p.needsAcceptance, draft: !p.policies.reviewedByCounsel, version: p.policies.termsVersion }))
      .catch(() => setPolicies(null));
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await customerApi.bookInspection(propertyId, { product, notes, accessContact, preferredDates: date ? [date] : [], ...(phone.trim() ? { phone: phone.trim() } : {}), whatsappOptIn: whatsapp && phone.trim() !== "", ...(policies?.needed ? { acceptPolicies: accept } : {}) });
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
        {products.map((p) => (
          <button key={p.name} type="button" role="radio" aria-checked={product === p.name} className={`acct-product${product === p.name ? " is-selected" : ""}`} onClick={() => setProduct(p.name)}>
            <strong>{p.name}</strong>
            <span>{p.description}</span>
            <span>{formatInr(p.priceInr)}</span>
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
      <label>
        Mobile number (optional)
        <input type="tel" inputMode="tel" autoComplete="tel" value={phone} maxLength={16} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit Indian mobile" />
      </label>
      <label className="acct-check">
        <input type="checkbox" checked={whatsapp} disabled={phone.trim() === ""} onChange={(e) => setWhatsapp(e.target.checked)} />
        Send me updates about this inspection on WhatsApp (scheduling, report ready). You can ask us to stop at any time.
      </label>
      <p className="acct-muted">We email updates to the address you signed in with.</p>
      {policies?.needed && (
        <label className="acct-check">
          <input type="checkbox" required checked={accept} onChange={(e) => setAccept(e.target.checked)} />
          <span>
            I accept the <Link href="/privacy">terms and privacy notice</Link> (version {policies.version}
            {policies.draft ? ", draft pending legal review" : ""}).
          </span>
        </label>
      )}
      {error && <p className="acct-alert" role="alert">{error}</p>}
      <p className="acct-muted">After you request it, you can pay online from My properties if online payment is available; otherwise our team confirms payment with you before the inspection.</p>
      <button type="submit" className="acct-button" disabled={busy}>{busy ? "Sending…" : "Request inspection"}</button>
    </form>
  );
}
