"use client";

import { useState } from "react";
import { FEATURES, FEATURE_KEYS, visibleAnnouncement, type Announcement } from "@pi/domain/site";
import { usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import AdminFrame, { Loading } from "./admin-frame";
import { fromIstDateTime, istDateTime, useSettings } from "./use-settings";

const EMPTY: Announcement = { text: "", tone: "info", active: false, startsAt: null, endsAt: null };

/** The banner customers see, feature switches and the cities served. */
export default function SiteAdmin() {
  const s = useSettings("Saved. Customers see the change within a minute.");
  const [city, setCity] = useState("");
  if (!usingApi) return <NeedsApi title="Admin · Site" />;
  const settings = s.settings;
  if (!settings) return <Loading error={s.loadError} />;
  const a = settings.announcement ?? EMPTY;
  const setA = (patch: Partial<Announcement>) => s.update({ ...settings, announcement: { ...a, ...patch } });
  const preview = visibleAnnouncement(a, new Date().toISOString());
  const addCity = () => {
    const name = city.trim().replace(/\s+/g, " ");
    if (!name) return;
    s.update({ ...settings, cities: [...settings.cities, name] });
    setCity("");
  };

  return (
    <AdminFrame title="Site" intro="What customers see before they book: the banner, what is switched on, and where you inspect." updatedAt={settings.updatedAt}
      updatedBy={settings.updatedBy} dirty={s.dirty} problems={s.problems} message={s.message} onSave={() => void s.save()}>
      <section className="ops-panel">
        <h2>Announcement banner</h2>
        <p className="ops-muted">Shown at the top of the customer sites. Keep it short and factual; it is public.</p>
        <label className="ops-check"><input type="checkbox" checked={a.active} onChange={(e) => setA({ active: e.target.checked })} /> Show the banner</label>
        <label className="ops-field"><span>Text ({a.text.trim().length}/240)</span>
          <textarea className="ops-input" rows={2} maxLength={240} value={a.text} onChange={(e) => setA({ text: e.target.value })} />
        </label>
        <div className="ops-grid-3">
          <label className="ops-field"><span>Tone</span>
            <select className="ops-input" value={a.tone} onChange={(e) => setA({ tone: e.target.value === "warning" ? "warning" : "info" })}>
              <option value="info">Information</option>
              <option value="warning">Warning</option>
            </select>
          </label>
          <label className="ops-field"><span>From (India time, optional)</span>
            <input className="ops-input" type="datetime-local" value={istDateTime(a.startsAt)} onChange={(e) => setA({ startsAt: fromIstDateTime(e.target.value) })} />
          </label>
          <label className="ops-field"><span>Until (India time, optional)</span>
            <input className="ops-input" type="datetime-local" value={istDateTime(a.endsAt)} onChange={(e) => setA({ endsAt: fromIstDateTime(e.target.value) })} />
          </label>
        </div>
        <p className="ops-muted">{preview ? <>Customers see now: <strong>{preview.text}</strong></> : "Customers see no banner now."}</p>
      </section>

      <section className="ops-panel">
        <h2>Feature switches</h2>
        <p className="ops-muted">Switching a feature off refuses it in the API as well as hiding it. Work already in progress carries on.</p>
        {FEATURE_KEYS.map((key) => (
          <div key={key} className="ops-switch">
            <input id={`feature-${key}`} type="checkbox" role="switch" aria-checked={settings.features[key]} aria-describedby={`feature-${key}-about`}
              checked={settings.features[key]} onChange={(e) => s.update({ ...settings, features: { ...settings.features, [key]: e.target.checked } })} />
            <div>
              <label htmlFor={`feature-${key}`}>{FEATURES[key].label}</label>{" "}
              <span className={`ops-pill ${settings.features[key] ? "ops-pill--ok" : "ops-pill--warn"}`}>{settings.features[key] ? "On" : "Off"}</span>
              <p id={`feature-${key}-about`} className="ops-muted">{FEATURES[key].description}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="ops-panel">
        <h2>Cities served</h2>
        <p className="ops-muted">{settings.cities.length === 0 ? "No cities listed: customers can book anywhere. Add the cities you inspect in to limit bookings to them." : "Only properties in these cities can be booked. Others see that you do not inspect there yet."}</p>
        <ul className="ops-chips">
          {settings.cities.map((c, i) => (
            <li key={`${c}-${i}`}>{c} <button type="button" className="ops-link-danger" aria-label={`Remove ${c}`} onClick={() => s.update({ ...settings, cities: settings.cities.filter((_, j) => j !== i) })}>Remove</button></li>
          ))}
        </ul>
        <div className="ops-filters">
          <label className="ops-field"><span>Add a city</span>
            <input className="ops-input" value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCity(); } }} />
          </label>
          <button type="button" className="ops-button ops-button--ghost" onClick={addCity} disabled={!city.trim()}>Add</button>
        </div>
      </section>
    </AdminFrame>
  );
}
