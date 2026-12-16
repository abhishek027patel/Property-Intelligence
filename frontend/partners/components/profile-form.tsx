"use client";

import { useState, type FormEvent } from "react";
import { SERVICE_CATEGORIES, vendorProfileProblems, type ServiceCategory, type VendorProfileInput } from "@pi/domain/vendors";
import { act } from "@/lib/api";
import type { VendorView } from "@/lib/types";

const empty: VendorProfileInput = { businessName: "", contactName: "", phone: "+91", gstin: null, categories: [], cities: [], yearsInBusiness: null, about: "" };

/** The business profile, for registration and later changes. Checked with the same rules as the API. */
export default function ProfileForm({ initial, onSaved }: { initial: VendorView | null; onSaved: (v: VendorView) => void }) {
  const [form, setForm] = useState<VendorProfileInput>(initial ? { businessName: initial.businessName, contactName: initial.contactName, phone: initial.phone, gstin: initial.gstin, categories: initial.categories, cities: initial.cities, yearsInBusiness: initial.yearsInBusiness, about: initial.about } : empty);
  const [cities, setCities] = useState(form.cities.join(", "));
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof VendorProfileInput>(k: K, v: VendorProfileInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (c: ServiceCategory) => set("categories", form.categories.includes(c) ? form.categories.filter((x) => x !== c) : [...form.categories, c]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input: VendorProfileInput = { ...form, phone: form.phone.replace(/[\s-]/g, ""), gstin: form.gstin?.trim().toUpperCase() || null, cities: cities.split(",").map((c) => c.trim()).filter(Boolean), about: form.about.trim() };
    const found = vendorProfileProblems(input);
    setProblems(found);
    if (found.length) return;
    setBusy(true);
    const r = await act<VendorView>("/v1/partner/me", initial ? "PUT" : "POST", input);
    setBusy(false);
    if (r.ok) onSaved(r.data);
    else setProblems([r.message]);
  }

  return (
    <form className="pp-form" onSubmit={submit} noValidate>
      {problems.length > 0 && (
        <div className="pp-alert" role="alert">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      <label className="pp-field">
        <span>Business name</span>
        <input className="pp-input" value={form.businessName} onChange={(e) => set("businessName", e.target.value)} autoComplete="organization" required />
      </label>
      <div className="pp-two">
        <label className="pp-field">
          <span>Contact person</span>
          <input className="pp-input" value={form.contactName} onChange={(e) => set("contactName", e.target.value)} autoComplete="name" required />
        </label>
        <label className="pp-field">
          <span>Mobile number</span>
          <input className="pp-input" value={form.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" autoComplete="tel" required />
          <span className="pp-hint">Shared with a customer only after they choose your quote.</span>
        </label>
      </div>
      <div className="pp-two">
        <label className="pp-field">
          <span>GSTIN (optional)</span>
          <input className="pp-input" value={form.gstin ?? ""} onChange={(e) => set("gstin", e.target.value || null)} autoCapitalize="characters" spellCheck={false} />
        </label>
        <label className="pp-field">
          <span>Years in business (optional)</span>
          <input className="pp-input" value={form.yearsInBusiness ?? ""} onChange={(e) => set("yearsInBusiness", e.target.value === "" ? null : Number(e.target.value))} inputMode="numeric" />
        </label>
      </div>
      <fieldset className="pp-field" style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="pp-legend">Kinds of work</legend>
        <div className="pp-checks">
          {SERVICE_CATEGORIES.map((c) => (
            <label key={c} className="pp-check">
              <input type="checkbox" checked={form.categories.includes(c)} onChange={() => toggle(c)} />
              {c}
            </label>
          ))}
        </div>
        <span className="pp-hint">Electrical work needs a current licence, checked by our team, before you get electrical requests.</span>
      </fieldset>
      <label className="pp-field">
        <span>Cities you work in</span>
        <input className="pp-input" value={cities} onChange={(e) => setCities(e.target.value)} placeholder="Indore, Bhopal" />
        <span className="pp-hint">Separate cities with commas.</span>
      </label>
      <label className="pp-field">
        <span>About your business (optional)</span>
        <textarea className="pp-input" value={form.about} onChange={(e) => set("about", e.target.value)} maxLength={1000} />
      </label>
      {initial && (
        <p className="pp-note">Changing the business name or GSTIN means our team checks your business again before you receive new requests.</p>
      )}
      <div className="pp-actions">
        <button className="pp-button" type="submit" disabled={busy}>
          {initial ? "Save changes" : "Register business"}
        </button>
      </div>
    </form>
  );
}
