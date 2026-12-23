"use client";

import { useEffect, useState } from "react";
import { DESIGN_IMAGE_PURPOSES, type DesignImagePurpose, type ShownImage } from "@pi/domain/design-images";
import { usingApi } from "@/lib/config";
import { errorMessage } from "@/lib/designs";
import { images, type ImageList } from "@/lib/images";
import { photoCopy } from "@/lib/photo";

const PURPOSES = Object.entries(DESIGN_IMAGE_PURPOSES) as [DesignImagePurpose, string][];

function Kept({ designId, image, busy, onRemove }: { designId: string; image: ShownImage; busy: boolean; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null), [failed, setFailed] = useState(false), [sure, setSure] = useState(false);
  useEffect(() => {
    let live = true, made: string | null = null;
    images.content(designId, image.id).then((b) => { if (live) setUrl((made = URL.createObjectURL(b))); }, () => live && setFailed(true));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [designId, image.id]);
  const name = DESIGN_IMAGE_PURPOSES[image.purpose];
  return (
    <li>
      {/* Private, and already on this device: the image service must not see it. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt={`${name}, added ${image.createdAt.slice(0, 10)}`} width={image.width} height={image.height} /> : <span className="st-muted" role="status">{failed ? "This photo could not be opened." : "Opening…"}</span>}
      <span>{name}</span>
      {sure ? <span><button type="button" className="st-link danger" disabled={busy} onClick={onRemove}>Delete it</button> <button type="button" className="st-link" onClick={() => setSure(false)}>Keep it</button></span>
        : <button type="button" className="st-link" aria-label={`Delete: ${name}, added ${image.createdAt.slice(0, 10)}`} onClick={() => setSure(true)}>Delete</button>}
    </li>
  );
}

/** Photos the customer chose to keep with this design. Nothing is sent until they agreed to how it is kept. */
export default function Photos({ designId }: { designId: string }) {
  const [list, setList] = useState<ImageList | null>(null), [agreed, setAgreed] = useState(false), [purpose, setPurpose] = useState<DesignImagePurpose>("ROOM");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!usingApi) return;
    let live = true;
    images.list(designId).then((l) => live && setList(l), (e: unknown) => live && setProblem(errorMessage(e)));
    return () => { live = false; };
  }, [designId]);
  if (!usingApi) return <p>Photos can be kept once you are signed in. In sample mode nothing leaves this browser tab.</p>;
  if (!list) return problem ? <p className="st-error" role="alert">{problem}</p> : <p className="st-muted" role="status">Loading…</p>;

  async function run(f: () => Promise<void>) {
    setBusy(true); setProblem(null);
    try { await f(); } catch (e) { setProblem(e instanceof Error && !("status" in e) ? e.message : errorMessage(e)); } finally { setBusy(false); }
  }
  const add = (file: File | undefined) => file && void run(async () => {
    const kept = await images.add(designId, purpose, list.consent.version, await photoCopy(file));
    setList((l) => l && { ...l, images: [...l.images.filter((i) => i.id !== kept.id), kept] });
  });
  const full = list.images.length >= list.limit;
  return (
    <div className="st-photos">
      {!list.images.length && <p>Keep photos of your home or of styles you like, so you find them here on any device.</p>}
      {list.images.length > 0 && <ul>{list.images.map((i) => <Kept key={i.id} designId={designId} image={i} busy={busy} onRemove={() => void run(async () => { await images.remove(designId, i.id); setList((l) => l && { ...l, images: l.images.filter((x) => x.id !== i.id) }); })} />)}</ul>}
      {problem && <p className="st-error" role="alert">{problem}</p>}
      {!list.available ? <p className="st-muted">Photos cannot be added at the moment.</p> : full ? <p>This design keeps {list.limit} photos. Delete one to add another.</p> : !agreed ? (
        <section className="st-consent" aria-labelledby="photos-consent">
          <h3 id="photos-consent">Before you add a photo</h3>
          <ul>{list.consent.points.map((p) => <li key={p}>{p}</li>)}</ul>
          <p>{list.consent.advice}</p>
          <div className="st-chips"><button type="button" className="st-button" onClick={() => setAgreed(true)}>I agree</button></div>
        </section>
      ) : (
        <div className="st-trace-form">
          <label>What it shows<select value={purpose} disabled={busy} onChange={(e) => setPurpose(e.target.value as DesignImagePurpose)}>{PURPOSES.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>
          <label className="st-button st-file" aria-disabled={busy}>{busy ? "Checking the photo…" : "Add a photo"}<input type="file" accept="image/*" disabled={busy} onChange={(e) => { add(e.target.files?.[0]); e.target.value = ""; }} /></label>
        </div>
      )}
      {busy && <p className="sr-only" role="status">Checking the photo…</p>}
    </div>
  );
}
