"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { ProductSetting } from "@pi/domain/settings";
import { PRODUCTS } from "@pi/domain/operations";
import { todayInIndia } from "@pi/domain/format";
import { formatInr } from "@pi/domain/trust";
import { quoteAll, type BookingQuote } from "@pi/web-auth/customer";
import { customerApi, errorText } from "@/lib/customer/api";

const fallback: ProductSetting[] = Object.entries(PRODUCTS).filter(([, p]) => p.available).map(([name, p]) => ({ name, ...p, cityPrices: [] }));

/**
 * Book an inspection for a property the customer added (SSOT 84). Prices come from the admin's settings: the price in
 * the property's city, any offer, and a coupon the customer enters. The booking keeps the price shown here.
 */
export default function BookInspection({ propertyId }: { propertyId: string }) {
  const [products, setProducts] = useState<ProductSetting[]>(fallback);
  const [product, setProduct] = useState<string>(fallback[0]!.name);
  const [quotes, setQuotes] = useState<Record<string, BookingQuote>>({});
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<string | null>(null);
  const [couponNote, setCouponNote] = useState<string | null>(null);
  useEffect(() => {
    customerApi
      .products()
      .then(async (list) => {
        if (list.length === 0) return;
        setProducts(list);
        setProduct((current) => (list.some((p) => p.name === current) ? current : list[0]!.name));
        setQuotes(await quoteAll(customerApi, propertyId, list.map((p) => p.name)));
      })
      .catch(() => undefined);
  }, [propertyId]);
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
  const [done, setDone] = useState<number | null>(null);
  const today = todayInIndia();

  const selected = products.find((p) => p.name === product) ?? products[0]!;
  const q = quotes[product];
  const anyQuote = Object.values(quotes)[0];
  const blocked = anyQuote && !anyQuote.bookingsOpen ? "New bookings are paused for now. Please try again later."
    : anyQuote && !anyQuote.cityServed ? `We do not inspect in ${anyQuote.city} yet. We will let you know when we do.` : null;

  /** The coupon is sent only once the API has accepted it, so the price shown is the price booked. */
  const applyCoupon = async (code: string, forProduct: string) => {
    setCouponNote(null);
    try {
      const result = await customerApi.quote(propertyId, forProduct, code);
      if (result.couponProblem) {
        setCoupon(null);
        setCouponNote(result.couponProblem);
        setQuotes((all) => ({ ...all, [forProduct]: { ...result, couponProblem: null } }));
        return;
      }
      setCoupon(code);
      setQuotes((all) => ({ ...all, [forProduct]: result }));
      setCouponNote(`${result.offer?.label ?? "Code"} applied.`);
    } catch (e) {
      setCouponNote(errorText(e));
    }
  };
  const choose = (name: string) => {
    setProduct(name);
    if (coupon) void applyCoupon(coupon, name);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const job = await customerApi.bookInspection(propertyId, {
        product, ...(coupon ? { coupon } : {}), notes, accessContact: selected.siteVisit ? accessContact : "", preferredDates: selected.siteVisit && date ? [date] : [],
        ...(phone.trim() ? { phone: phone.trim() } : {}), whatsappOptIn: whatsapp && phone.trim() !== "", ...(policies?.needed ? { acceptPolicies: accept } : {}),
      });
      setDone(job.priceInr);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (done !== null) {
    return (
      <section className="acct-form">
        <p className="acct-ok" role="status">Request received for {propertyId} at {formatInr(done)}. Our team will contact you to confirm payment and a time.</p>
        <Link className="acct-button" href="/account">Go to my properties →</Link>
      </section>
    );
  }

  return (
    <form className="acct-form" onSubmit={(e) => void submit(e)}>
      <h2>Book an inspection</h2>
      {blocked && <p className="acct-alert" role="alert">{blocked}</p>}
      <div className="acct-products" role="radiogroup" aria-label="Product">
        {products.map((p) => {
          const pq = quotes[p.name];
          return (
            <button key={p.name} type="button" role="radio" aria-checked={product === p.name} className={`acct-product${product === p.name ? " is-selected" : ""}`} onClick={() => choose(p.name)}>
              <strong>{p.name}</strong>
              <span>{p.description}</span>
              {pq && pq.discountInr > 0 ? (
                <span><s aria-label={`was ${formatInr(pq.listPriceInr)}`}>{formatInr(pq.listPriceInr)}</s> {formatInr(pq.priceInr)} · {pq.offer?.label}</span>
              ) : (
                <span>{formatInr(pq ? pq.priceInr : p.priceInr)}</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="acct-coupon">
        <label>
          Coupon code (optional)
          <input value={couponInput} maxLength={20} autoCapitalize="characters" onChange={(e) => setCouponInput(e.target.value.toUpperCase())} />
        </label>
        <button type="button" className="acct-button acct-button--ghost" disabled={!couponInput.trim()} onClick={() => void applyCoupon(couponInput.trim(), product)}>Apply</button>
        {coupon && <button type="button" className="acct-link" onClick={() => { setCoupon(null); setCouponInput(""); setCouponNote(null); void quoteAll(customerApi, propertyId, [product]).then((r) => setQuotes((all) => ({ ...all, ...r }))); }}>Remove code</button>}
      </div>
      {couponNote && <p className="acct-muted" role="status">{couponNote}</p>}
      {selected.siteVisit && (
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
      {q && (
        <p className="acct-total" role="status">
          You pay <strong>{formatInr(q.priceInr)}</strong>{q.discountInr > 0 && <> ({formatInr(q.listPriceInr)} − {formatInr(q.discountInr)}, {q.offer?.label})</>}, including taxes.
        </p>
      )}
      <p className="acct-muted">After you request it, you can pay online from My properties if online payment is available; otherwise our team confirms payment with you before the inspection.</p>
      <button type="submit" className="acct-button" disabled={busy || blocked !== null}>{busy ? "Sending…" : "Request inspection"}</button>
    </form>
  );
}
