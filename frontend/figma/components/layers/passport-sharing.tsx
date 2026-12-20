"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  correctionProblems,
  correctionStatusLabel,
  NEVER_SHARED,
  SHARE_DURATIONS_DAYS,
  SHARE_RELATIONSHIPS,
  SHARE_SCOPES,
  shareInputProblems,
  shareScopeDetail,
  shareScopeLabel,
  shareStatusLabel,
  type OwnerShareView,
  type PassportCorrection,
  type ShareDuration,
  type ShareInput,
  type ShareRelationship,
  type ShareScope,
} from "@pi/domain/passport-sharing";
import type { PassportEvent, PropertyDocument } from "@pi/domain/property";
import { formatDate, formatDateTime } from "@pi/domain/format";
import { customerApi, errorText } from "@/lib/customer/api";

const blank = (): ShareInput => ({ recipientName: "", relationship: "Buyer", scope: "PASSPORT", includeDocuments: false, days: 7, consent: false });

/** Share the Passport with one named person for a set time; see each view; withdraw (SSOT 130.11). */
export function PassportShares({ propertyId }: { propertyId: string }) {
  const [shares, setShares] = useState<OwnerShareView[] | null>(null);
  const [input, setInput] = useState<ShareInput>(blank);
  const [created, setCreated] = useState<{ url: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    customerApi.passportShares(propertyId).then(setShares).catch((e: unknown) => setMessage({ ok: false, text: errorText(e) }));
  }, [propertyId]);
  useEffect(load, [load]);

  const problems = input.recipientName ? shareInputProblems(input) : [];
  const set = <K extends keyof ShareInput>(k: K, v: ShareInput[K]) => setInput((i) => ({ ...i, [k]: v }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const { url } = await customerApi.createPassportShare(propertyId, { ...input, recipientName: input.recipientName.trim() });
      setCreated({ url, name: input.recipientName.trim() });
      setCopied(false);
      setInput(blank());
      load();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (s: OwnerShareView) => {
    try {
      await customerApi.revokePassportShare(propertyId, s.id);
      setMessage({ ok: true, text: `The link for ${s.recipientName} no longer works.` });
      load();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    }
  };
  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <form className="passport-add passport-share" onSubmit={(e) => void submit(e)} aria-labelledby="share-title">
      <h3 id="share-title">Share this Passport</h3>
      <p>Give one person read-only access through a private link, for a set time. You see each time it is opened and can withdraw it at any time.</p>
      <div className="passport-add__grid">
        <label><span>Who it is for</span><input value={input.recipientName} maxLength={80} autoComplete="off" placeholder="Their name" onChange={(e) => set("recipientName", e.target.value)} /></label>
        <label><span>They are your</span>
          <select value={input.relationship} onChange={(e) => set("relationship", e.target.value as ShareRelationship)}>{SHARE_RELATIONSHIPS.map((r) => <option key={r}>{r}</option>)}</select>
        </label>
        <label><span>Link works for</span>
          <select value={input.days} onChange={(e) => set("days", Number(e.target.value) as ShareDuration)}>{SHARE_DURATIONS_DAYS.map((d) => <option key={d} value={d}>{d === 1 ? "1 day" : `${d} days`}</option>)}</select>
        </label>
      </div>
      <fieldset>
        <legend>What to share</legend>
        {SHARE_SCOPES.map((s: ShareScope) => (
          <label key={s} className="passport-add__check">
            <input type="radio" name="share-scope" checked={input.scope === s} onChange={() => set("scope", s)} />
            <span><strong>{shareScopeLabel[s]}</strong> · {shareScopeDetail[s]}</span>
          </label>
        ))}
        <label className="passport-add__check">
          <input type="checkbox" checked={input.includeDocuments} onChange={(e) => set("includeDocuments", e.target.checked)} />
          <span>Also show the names and status of my documents (not the files)</span>
        </label>
      </fieldset>
      <p className="passport-share__never">Never shared: {NEVER_SHARED.join("; ")}.</p>
      <label className="passport-add__check">
        <input type="checkbox" checked={input.consent} onChange={(e) => set("consent", e.target.checked)} />
        <span>I want to share this with {input.recipientName.trim() || "this person"}. Anyone who has the link can open it until it expires or I withdraw it.</span>
      </label>
      {problems.length > 0 && <ul className="passport-add__problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {message && <p role="status" className={message.ok ? "passport-add__ok" : "passport-add__bad"}>{message.text}</p>}
      <button type="submit" className="passport-add__submit" disabled={busy || !input.recipientName || problems.length > 0}>{busy ? "Creating…" : "Create the link"}</button>

      {created && (
        <div className="passport-share__link" role="status">
          <p>Link for {created.name}. Copy it now: for your security we cannot show it again.</p>
          <input readOnly value={created.url} aria-label={`Link for ${created.name}`} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="passport-add__submit" onClick={() => void copy()}>{copied ? "Copied" : "Copy the link"}</button>
        </div>
      )}

      {shares && shares.length > 0 && (
        <div className="passport-add__own">
          <h4>Your links</h4>
          <ul>
            {shares.map((s) => (
              <li key={s.id}>
                <span>
                  <strong>{s.recipientName}</strong> ({s.relationship}) · {shareScopeLabel[s.scope]}{s.includeDocuments ? " + document list" : ""} · {shareStatusLabel[s.shareStatus]}
                  {s.shareStatus === "ACTIVE" ? ` until ${formatDateTime(s.expiresAt)}` : ""}
                  <br />
                  Opened {s.viewCount === 0 ? "not yet" : `${s.viewCount} time${s.viewCount === 1 ? "" : "s"}, last ${formatDateTime(s.views[0] ?? s.createdAt)}`}
                </span>
                {s.shareStatus === "ACTIVE" && <button type="button" onClick={() => void revoke(s)}>Withdraw</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}

/** Ask for a published record to be corrected (SSOT 130.11). Staff decide; an accepted note shows on the record. */
export function PassportCorrections({ propertyId, events, documents }: { propertyId: string; events: PassportEvent[]; documents: PropertyDocument[] }) {
  const correctable = events.filter((e) => !e.ownerEntry);
  const [list, setList] = useState<PassportCorrection[] | null>(null);
  const [eventId, setEventId] = useState(correctable[0]?.id ?? "");
  const [text, setText] = useState("");
  const [docs, setDocs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    customerApi.passportCorrections(propertyId).then(setList).catch((e: unknown) => setMessage({ ok: false, text: errorText(e) }));
  }, [propertyId]);
  useEffect(load, [load]);
  if (!correctable.length) return null;

  const input = { eventId, text: text.trim(), documentIds: docs };
  const problems = text ? correctionProblems(input, events, documents.map((d) => d.id)) : [];
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await customerApi.requestPassportCorrection(propertyId, input);
      setText("");
      setDocs([]);
      setMessage({ ok: true, text: "Sent. Our team checks the record and replies here; the original stays until then." });
      load();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  const withdraw = async (c: PassportCorrection) => {
    try {
      await customerApi.withdrawPassportCorrection(propertyId, c.id);
      load();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    }
  };

  return (
    <form className="passport-add" onSubmit={(e) => void submit(e)} aria-labelledby="correct-title">
      <h3 id="correct-title">Something wrong in the Passport?</h3>
      <p>Tell us which record and what it should say. If we agree, the correction is shown on the record with the date; the original is kept.</p>
      <div className="passport-add__grid">
        <label><span>Record</span>
          <select value={eventId} onChange={(e) => setEventId(e.target.value)}>{correctable.map((e) => <option key={e.id} value={e.id}>{formatDate(e.date)} · {e.title}</option>)}</select>
        </label>
      </div>
      <label><span>What is wrong, and what it should say</span><textarea className="passport-share__text" value={text} maxLength={1200} rows={4} onChange={(e) => setText(e.target.value)} /></label>
      {documents.length > 0 && (
        <fieldset>
          <legend>Supporting documents (optional)</legend>
          {documents.map((d) => (
            <label key={d.id} className="passport-add__check">
              <input type="checkbox" checked={docs.includes(d.id)} onChange={(e) => setDocs((cur) => (e.target.checked ? [...cur, d.id].slice(0, 5) : cur.filter((x) => x !== d.id)))} />
              <span>{d.type}{d.documentDate ? ` · ${formatDate(d.documentDate)}` : ""}</span>
            </label>
          ))}
        </fieldset>
      )}
      {problems.length > 0 && <ul className="passport-add__problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {message && <p role="status" className={message.ok ? "passport-add__ok" : "passport-add__bad"}>{message.text}</p>}
      <button type="submit" className="passport-add__submit" disabled={busy || !text || problems.length > 0}>Send the request</button>
      {list && list.length > 0 && (
        <div className="passport-add__own">
          <h4>Your requests</h4>
          <ul>
            {list.map((c) => (
              <li key={c.id}>
                <span>
                  <strong>{c.eventTitle}</strong> · {correctionStatusLabel[c.status]} · {formatDate(c.createdAt)}
                  <br />{c.text}
                  {c.staffNote && <><br />Our reply: {c.staffNote}</>}
                </span>
                {c.status === "OPEN" && <button type="button" onClick={() => void withdraw(c)}>Withdraw</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
