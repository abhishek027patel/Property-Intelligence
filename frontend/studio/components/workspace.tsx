"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { ShownProduct } from "@pi/domain/catalog";
import type { ProductAsk } from "@pi/domain/design-products";
import { mayAskForImage, mayAskForProducts } from "@pi/domain/product-ask";
import { DESIGN_LIMITS, designLabelText, designTitleProblem, measurementLabel } from "@pi/domain/design";
import { ideasFor } from "@pi/domain/design-ideas";
import { lightsIn, lightsText, timeIn, type TimeOfDay } from "@pi/domain/design-lights";
import { finishText } from "@pi/domain/design-surfaces";
import { issueLabel, verificationLabel } from "@pi/domain/trust";
import { paletteFor, WALL_NAMES } from "@pi/domain/design-style";
import { AI_NOTICE, designs, errorMessage, errorStatus, takeNote, type DesignView, type VersionItem } from "@/lib/designs";
import { modelFile, productsById } from "@/lib/products";
import type { Photo } from "@/lib/photo";
import { usingApi } from "@/lib/config";
import type { RenderAsk } from "@/lib/renders";
import { signIn, useWho } from "@/lib/session";
import Compass from "./compass";
import Composer from "./composer";
import Fold from "./fold";
import Plan from "./plan";
import Top, { SampleNotice } from "./top";

/** Messages of this visit that made no version (questions, refusals), shown after the version they followed. */
type Aside = { after: number; request: string | null; reply: string; /** Real products to choose from. */ ask?: ProductAsk; /** The photo this is about, and whether its colours are offered as a style. */ photo?: Photo; look?: boolean; /** The photo-quality image being made. */ render?: string };
// Loaded when first used, so the design itself opens fast on a phone.
const Arrange = lazy(() => import("./arrange"));
const FrontView = lazy(() => import("./front-view"));
const Parts = lazy(() => import("./parts"));
const PhotoLookCard = lazy(() => import("./photo-look"));
const ProductList = lazy(() => import("./product-list"));
const ProductOffers = lazy(() => import("./product-offers"));
const Photos = lazy(() => import("./photos"));
const Quotes = lazy(() => import("./quotes"));
const Renders = lazy(() => import("./renders"));
const RenderInChat = lazy(() => import("./renders").then((m) => ({ default: m.RenderInChat })));
const View3D = lazy(() => import("@pi/design-3d/view"));

const LOADING = <p className="st-muted" role="status">Loading…</p>;

/** A small copy that is already on this device, so there is nothing for the image service to make smaller. */
// eslint-disable-next-line @next/next/no-img-element
const Preview = ({ photo }: { photo: Photo }) => <img src={photo.preview} alt={`Your photo, ${photo.name}`} />;

const severityText = { CRITICAL: "Critical severity", HIGH: "High severity", MEDIUM: "Medium severity", LOW: "Low severity" } as const;
/** Chat on the left, the design on the right; every change is a saved version (SSOT 137.1, 137.4). */
export default function Workspace({ designId }: { designId: string }) {
  const router = useRouter();
  const who = useWho();
  const [latest, setLatest] = useState<DesignView | null>(null);
  const [shown, setShown] = useState<DesignView | null>(null);
  const [versions, setVersions] = useState<VersionItem[]>([]);
  const [asides, setAsides] = useState<Aside[]>([]);
  const [failed, setFailed] = useState<{ status: number; message: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"chat" | "design">("chat");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [in3d, setIn3d] = useState(false);
  const [time, setTime] = useState<TimeOfDay>("DAY");
  const [problem, setProblem] = useState<string | null>(null);
  const [products, setProducts] = useState<ShownProduct[] | null>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const log = useRef<HTMLOListElement>(null);

  const fetchDesign = useCallback(() => Promise.all([designs.get(designId), designs.versions(designId)]), [designId]);
  const put = useCallback(([view, list]: [DesignView, VersionItem[]]) => {
    setLatest(view);
    setShown(view);
    setVersions([...list].sort((a, b) => a.version - b.version));
  }, []);

  useEffect(() => {
    if (!who.signedIn) return;
    let live = true;
    fetchDesign().then(
      (got) => {
        if (!live) return;
        put(got);
        const view = got[0], note = takeNote(designId);
        if (note && view.design.latestVersion === 1) setAsides([{ after: 1, request: null, reply: note }]);
      },
      (e: unknown) => live && setFailed({ status: errorStatus(e), message: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [who.signedIn, fetchDesign, put, designId]);

  // Keep the newest message in view.
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [versions, asides, busy, tab]);

  // The real products in the design on screen, as the catalogue shows them today.
  const productIds = [...new Set(shown?.version.data.items.flatMap((i) => (i.product ? [i.product.id] : [])))].sort().join(",");
  useEffect(() => {
    if (!productIds) return;
    let live = true;
    productsById(productIds.split(",")).then((p) => live && setProducts(p), () => undefined);
    return () => { live = false; };
  }, [productIds]);

  // Only ideas that would work on this design as it is now.
  const ideas = useMemo(() => (latest ? ideasFor({ data: latest.version.data, selectedId }, { in3d, used: versions.map((v) => v.request) }) : []), [latest, versions, selectedId, in3d]);

  /** Runs one action at a time and shows what went wrong. A newer version elsewhere (409) is loaded, never overwritten. */
  async function run(f: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await f();
    } catch (e) {
      setProblem(errorMessage(e));
      if (errorStatus(e) === 409) await fetchDesign().then(put, () => undefined);
    } finally {
      setBusy(false);
    }
  }

  function saved(view: DesignView) {
    const { data: _data, ...item } = view.version;
    setLatest(view);
    setShown(view);
    setVersions((v) => [...v, item]);
  }

  /** A photo-quality image is not a change either: no version, no AI. */
  async function askForImage(v: DesignView, request: string | null, view: RenderAsk) {
    const say = (reply: string, render?: string) => setAsides((a) => [...a, { after: v.version.version, request, reply, ...(render ? { render } : {}) }]);
    setTab("chat");
    if (!usingApi) return say("Photo-quality images can be made once you are signed in. The 3D view shows the same design now.");
    const { renders } = await import("@/lib/renders");
    if (!(await renders.list(designId)).available) return say("Photo-quality images cannot be made at the moment. The 3D view shows the same design.");
    say("Making a photo-quality image from this version, with the same furniture and finishes as in 3D.", (await renders.ask(designId, v.version.version, view)).id);
  }

  function send(text: string) {
    const request = text.trim();
    if ((!request && !photo) || !latest) return;
    if (arranging) return setProblem("Save or cancel the arrangement on the plan first.");
    if (photo) return void run(async () => {
      // Read on this device: the photo itself goes nowhere.
      const { photoProductAsk } = await import("@pi/domain/design-photo"), ask = photoProductAsk(latest.version.data, request, photo.colours, selectedId);
      setAsides((a) => [...a, { after: latest.version.version, request, photo, reply: ask && "question" in ask ? ask.question : ask ? "I compared colour and kind, not shape." : "", ...(ask ? ("question" in ask ? {} : { ask }) : { look: true }) }]);
      // A question needs the photo again with the answer.
      if (!ask || !("question" in ask)) setPhoto(null);
      setDraft("");
    });
    if (mayAskForImage(request)) return void run(async () => {
      const data = latest.version.data, ask = (await import("@pi/domain/design-renders")).readRenderAsk(data, request)!;
      const room = ask.roomId === undefined ? (data.items.find((i) => i.id === selectedId)?.roomId ?? data.rooms.find((r) => r.type === "LIVING")?.id ?? data.rooms[0]?.id ?? null) : ask.roomId;
      await askForImage(latest, request, { roomId: room, time: ask.time ?? time });
      setDraft("");
    });
    // How to look at it is not a change: no version, no AI.
    const when = latest.version.data.layout === "SIDE_BY_SIDE" ? null : timeIn(request);
    if (when) {
      setTime(when); setIn3d(true); setTab("design"); setDraft("");
      return setAsides((a) => [...a, { after: latest.version.version, request, reply: `Showing the home in 3D ${{ DAY: "by day", EVENING: "in the evening", NIGHT: "at night" }[when]}.${when !== "DAY" && !latest.version.data.lights?.length ? " The design has no lights yet, so each room has one plain lamp. Try “Warm lights in every room”." : ""}` }]);
    }
    void run(async () => {
      // Looking for real products changes nothing until one is chosen: no version, no AI.
      const ask = mayAskForProducts(request) ? (await import("@pi/domain/design-products")).readProductAsk(latest.version.data, request, { selectedId }) : null;
      if (ask) {
        setAsides((a) => [...a, { after: latest.version.version, request, reply: "question" in ask ? ask.question : "", ...("question" in ask ? {} : { ask }) }]);
        return setDraft("");
      }
      const { view, notes } = await designs.send(designId, { baseVersion: latest.version.version, message: request, selectedId });
      if (!view) {
        setAsides((a) => [...a, { after: latest.version.version, request, reply: notes }]);
      } else {
        saved(view);
        if (notes) setAsides((a) => [...a, { after: view.version.version, request: null, reply: notes }]);
        if (!view.version.data.items.some((i) => i.id === selectedId)) setSelectedId(null);
      }
      setDraft("");
    });
  }

  const show = (n: number) => void run(async () => {
    setSelectedId(null);
    setArranging(false);
    setShown(n === latest?.version.version ? latest : await designs.version(designId, n));
    setTab("design");
  });
  const goBackTo = (v: DesignView) => void run(async () => saved(await designs.save(designId, { baseVersion: latest!.version.version, data: v.version.data, summary: `Went back to version ${v.version.version}.` })));

  function rename(event: FormEvent) {
    event.preventDefault();
    const title = (renaming ?? "").trim();
    const wrong = designTitleProblem(title);
    if (wrong) return setProblem(wrong);
    void run(async () => {
      await designs.rename(designId, title);
      setLatest((l) => l && { ...l, design: { ...l.design, title } });
      setRenaming(null);
    });
  }

  const here = `/d/${designId}`;
  if (!latest || !shown) {
    const notFound = failed?.status === 404;
    return (
      <>
        <Top returnTo={here} />
        <main className="st-message">
          {!who.signedIn && !who.loading ? (
            <><h1>Sign in to open this design</h1><p>Designs are private to the account that made them.</p><button type="button" className="st-button" onClick={() => void signIn(here)}>Sign in</button></>
          ) : failed ? (
            <><h1>{notFound ? "This design was not found" : "This design could not be opened"}</h1><p>{notFound ? "It may have been deleted, or it belongs to another account." : failed.message}</p><Link className="st-button" prefetch={false} href="/">Go to your designs</Link></>
          ) : (
            <p role="status">Opening your design…</p>
          )}
        </main>
      </>
    );
  }

  const old = shown.version.version !== latest.version.version;
  const data = shown.version.data;
  const selected = data.items.find((i) => i.id === selectedId) ?? null;
  const palette = paletteFor(data.style);
  const report = shown.report;
  const flagged = new Set(report?.notes.flatMap((n) => n.itemIds));
  const note = (a: Aside, key: string) => (
    <li key={key} className="st-turn">
      {(a.request || a.photo) && <p className="st-you"><span className="sr-only">You: </span>{a.photo && <Preview photo={a.photo} />}{a.request}</p>}
      <div className="st-reply note"><span className="sr-only">Studio: </span>{a.reply}
        {a.look && a.photo && <Suspense fallback={LOADING}><PhotoLookCard photo={a.photo} message={a.request ?? ""} data={latest.version.data} busy={busy || arranging} past={a.after !== latest.version.version}
          onUse={(patch, summary) => void run(async () => { saved(await designs.save(designId, { baseVersion: latest.version.version, patch, summary })); setTab("design"); })} /></Suspense>}
        {a.render && <Suspense fallback={LOADING}><RenderInChat designId={designId} id={a.render} rooms={latest.version.data.rooms} /></Suspense>}
        {a.ask && <Suspense fallback={LOADING}><ProductOffers ask={a.ask} data={latest.version.data} busy={busy || arranging} past={a.after !== latest.version.version}
          onChoose={(patch, summary, more) => void run(async () => { saved(await designs.save(designId, { baseVersion: latest.version.version, patch, summary })); if (more) setAsides((x) => [...x, { after: latest.version.version + 1, request: null, reply: more }]); setTab("design"); })} /></Suspense>}
      </div>
    </li>
  );

  return (
    <div className="st-work">
      <Top returnTo={here}>
        {renaming === null ? (
          <div className="st-title">
            <h1>{latest.design.title}</h1>
            <button type="button" className="st-link" onClick={() => setRenaming(latest.design.title)}>Rename</button>
          </div>
        ) : (
          <form className="st-title" onSubmit={rename}>
            <input aria-label="Design name" value={renaming} maxLength={DESIGN_LIMITS.titleChars} onChange={(e) => setRenaming(e.target.value)} />
            <button type="submit" className="st-link">Save</button>
            <button type="button" className="st-link" onClick={() => setRenaming(null)}>Cancel</button>
          </form>
        )}
      </Top>
      <div className="st-tabs" role="group" aria-label="Show">
        <button type="button" aria-pressed={tab === "chat"} onClick={() => setTab("chat")}>Chat</button>
        <button type="button" aria-pressed={tab === "design"} onClick={() => setTab("design")}>Design</button>
      </div>
      <main className="st-split" data-tab={tab}>
        <section className="st-chat" aria-label="Chat">
          <ol className="st-log" ref={log} aria-live="polite" aria-relevant="additions">
            {versions.flatMap((v) => [
              <li key={v.version} className="st-turn">
                {v.request && <p className="st-you"><span className="sr-only">You: </span>{v.request}</p>}
                <div className="st-reply">
                  <span className="sr-only">Studio: </span>
                  {v.source === "AI" && <span className="st-ai">AI suggestion</span>}
                  {v.summary}
                  <button type="button" className="st-version" aria-pressed={v.version === shown.version.version} onClick={() => show(v.version)}>
                    <b>v{v.version}</b> {v.version === shown.version.version ? "Showing" : "Show this version"}
                  </button>
                </div>
              </li>,
              ...asides.filter((a) => a.after === v.version).map((a, i) => note(a, `${v.version}-${i}`)),
            ])}
            {busy && <li className="st-muted" role="status">Working…</li>}
          </ol>
          {problem && <p className="st-error" role="alert">{problem}</p>}
          <div className="st-chips" role="group" aria-label="Ideas">
            {ideas.map((t) => <button key={t} type="button" className="st-chip" disabled={busy} onClick={() => send(t)}>{t}</button>)}
          </div>
          {selected && (
            <p className="st-about">About: <strong>{selected.name}</strong> · {data.rooms.find((r) => r.id === selected.roomId)?.name} · {selected.width} × {selected.depth} mm
              <button type="button" className="st-link" onClick={() => setSelectedId(null)}>Clear</button>
            </p>
          )}
          <Composer value={draft} onChange={setDraft} onSubmit={(e) => { e.preventDefault(); send(draft); }} busy={busy} label="Ask for a change" placeholder={selected ? "Make it bigger, show me real options, remove it…" : "Make the kitchen L-shaped, add a desk to bedroom 2…"} button="Send"
            onPhoto={(file) => void run(async () => { try { setPhoto(await (await import("@/lib/photo")).readPhoto(file)); } catch (e) { setProblem(e instanceof Error ? e.message : "This picture could not be opened."); } })}
            photo={photo && <div className="st-photo"><Preview photo={photo} /><span>Your photo stays on this device. Send it for its colours, or write “find a sofa like this”.</span><button type="button" className="st-link" onClick={() => setPhoto(null)}>Remove</button></div>}
            maxLength={DESIGN_LIMITS.requestChars} />
          <p className="st-muted st-fine">{old ? `Changes are made to the latest version (v${latest.version.version}). ` : ""}{latest.ai ? `${AI_NOTICE} AI can make mistakes: confirm on site before you buy or build.` : "Simple changes to furniture, finishes, lights and style work today, by fixed rules. AI is not connected yet."}</p>
        </section>

        <section className="st-design" aria-label="Design">
          <SampleNotice />
          {old && (
            <p className="st-old" role="status">You are looking at version {shown.version.version} of {latest.version.version}.
              <button type="button" className="st-link" disabled={busy} onClick={() => goBackTo(shown)}>Continue from this one</button>
              <button type="button" className="st-link" onClick={() => show(latest.version.version)}>Back to the latest</button>
            </p>
          )}
          {!arranging && data.rooms.length > 0 && (
            <div className="st-look" role="group" aria-label="Show the design as">
              <button type="button" aria-pressed={!in3d} onClick={() => setIn3d(false)}>Plan</button>
              <button type="button" aria-pressed={in3d} onClick={() => setIn3d(true)}>3D</button>
            </div>
          )}
          {/* On a phone the plan is wider than the screen and scrolls, so its words stay readable. */}
          {arranging && !old ? (
            <Suspense fallback={LOADING}><Arrange
              data={data} busy={busy} onCancel={() => setArranging(false)}
              onSave={(patch, summary) => void run(async () => { saved(await designs.save(designId, { baseVersion: latest.version.version, patch, summary })); setArranging(false); })}
            /></Suspense>
          ) : in3d && data.layout === "SIDE_BY_SIDE" ? (
            <p className="st-canvas st-muted st-empty">3D opens once the rooms are joined up. Until then it would show a home that is not yours.</p>
          ) : in3d ? (
            <Suspense fallback={<p className="st-canvas st-muted st-empty" role="status">Opening 3D…</p>}>
              <View3D data={data} products={products ?? undefined} load={modelFile} time={time} onTime={setTime} onImage={(view) => void run(() => askForImage(shown, null, { ...view, time }))} selectedId={selectedId} onSelect={setSelectedId} readOnly={old} fallback="This device cannot show 3D. The plan shows the same design." />
              <p className="st-muted st-fine">Drag to look around, pinch to zoom, tap an item to choose it. Wall thickness and the heights of doors and windows are usual sizes, not measured{time !== "DAY" && data.rooms.some((r) => !lightsIn(data, r).length) ? "; rooms without lights of their own have one plain lamp" : ""}{data.rooms.some((r) => r.ceilingHeight === null) ? "; so are ceilings without a height" : ""}.</p>
            </Suspense>
          ) : (
            <div className="st-canvas" role="region" aria-label="Plan" tabIndex={0}>
              <Plan data={data} selectedId={selectedId} onSelect={setSelectedId} readOnly={old} flagged={flagged} walls={report?.notes.flatMap((n) => (n.roomId && n.wall ? [{ roomId: n.roomId, wall: n.wall }] : []))} />
            </div>
          )}
          {selected && !arranging && <Suspense fallback={LOADING}><FrontView data={data} item={selected} /></Suspense>}
          {!old && !arranging && data.rooms.length > 1 && (
            <div className={data.layout === "SIDE_BY_SIDE" ? "st-arrange-offer open" : "st-arrange-offer"}>
              {data.layout === "SIDE_BY_SIDE" && <p>These rooms have their real sizes, but the plan does not know how they connect. Drag them into place, or say it in the chat: “The kitchen is to the right of the living room.”</p>}
              <button type="button" className={data.layout === "SIDE_BY_SIDE" ? "st-button" : "st-link"} disabled={busy} onClick={() => { setSelectedId(null); setArranging(true); }}>Arrange rooms</button>
            </div>
          )}
          <ul className="st-labels" aria-label="About this design">{shown.labels.map((l) => <li key={l}>{designLabelText[l]}</li>)}</ul>
          {!old && !arranging && data.rooms.length > 0 && (
            <Compass
              key={data.north ?? "none"} north={data.north} busy={busy}
              onSave={(side) => void run(async () => saved(await designs.save(designId, { baseVersion: latest.version.version, patch: [{ op: "setNorth", side }], summary: `North is at the ${WALL_NAMES[side]} of the plan.` })))}
            />
          )}
          {report && (
            <section className="st-report" aria-labelledby="report-title">
              <h2 id="report-title">From the report of {report.title}</h2>
              {report.notes.length === 0 && <p>The report has no open findings.</p>}
              <ul>
                {report.notes.map((n) => (
                  <li key={n.findingId}>
                    <h3>{n.title}</h3>
                    <p className="st-where">{n.location || "Location not recorded"}{n.roomName ? "" : " · not matched to a room on this plan"}</p>
                    <p>{n.advice}</p>
                    <p className="st-where">{severityText[n.severity]} · {verificationLabel[n.verification]} · {issueLabel[n.issue]}{n.professionalReview === "REQUIRED" ? " · Professional review required" : ""}</p>
                  </li>
                ))}
              </ul>
              <p>
                {report.url && <a className="st-link" href={report.url}>Read the findings and their evidence</a>}
                <button type="button" className="st-link" disabled={busy} onClick={() => void run(async () => { await designs.stopReport(designId); setShown((v) => v && { ...v, report: null }); setLatest((v) => v && { ...v, report: null }); })}>Stop using this report</button>
              </p>
            </section>
          )}
          <div className="st-facts">
            <section>
              <h2>Style</h2>
              {data.style ? (
                <><p><strong>{data.style.name}</strong></p><p>{data.style.notes}</p><div className="st-swatches" aria-hidden="true">{[palette.floor, palette.wood, palette.fabric, palette.tile].map((c) => <span key={c} style={{ background: c }} />)}</div></>
              ) : (
                <p>Not chosen yet. Try “light oak”, “white and minimal” or “warm walnut”.</p>
              )}
            </section>
            {data.rooms.some((r) => r.surfaces || lightsIn(data, r).length) && (
              <section>
                <h2>Finishes and lights</h2>
                <ul>{data.rooms.flatMap((r) => {
                  const looks = [r.surfaces?.floor && `Floor: ${finishText(r.surfaces.floor)}`, r.surfaces?.walls && `Walls: ${finishText(r.surfaces.walls)}`, ...lightsText(lightsIn(data, r))].filter(Boolean);
                  return looks.length ? [<li key={r.id}><strong>{r.name}</strong>{looks.map((l) => <small key={l as string}>{l}</small>)}</li>] : [];
                })}</ul>
              </section>
            )}
            {productIds && <Suspense fallback={LOADING}><ProductList data={data} products={products} /></Suspense>}
            <section>
              <h2>Checks</h2>
              <ul>
                <li className="ok">Everything fits: no overlaps, nothing past a wall.</li>
                {shown.check.warnings.map((w) => <li key={w.code + w.ids.join()} className="warn">{w.message}</li>)}
              </ul>
            </section>
            <section>
              <h2>Rooms · {shown.summary.areaM2} m²</h2>
              <ul>{data.rooms.map((r) => <li key={r.id}>{r.name}: {(r.width / 1000).toFixed(1)} × {(r.depth / 1000).toFixed(1)} m <small>{measurementLabel[r.measurement]}</small></li>)}</ul>
            </section>
          </div>
          <Fold title="Parts and cost"><Parts designId={designId} version={shown.version.version} title={latest.design.title} /></Fold>
          <Fold title="Quotes from makers"><Quotes designId={designId} version={shown.version.version} /></Fold>
          <Fold title="Photo-quality images"><Renders key={asides.filter((a) => a.render).length} designId={designId} rooms={data.rooms} /></Fold>
          <Fold title="Photos kept with this design"><Photos designId={designId} /></Fold>
          <p className="st-delete">
            {confirmDelete ? (
              <>Delete this design and all {latest.version.version} versions, with any photos and images kept with it? This cannot be undone.
                <button type="button" className="st-link danger" disabled={busy} onClick={() => void run(async () => { await designs.remove(designId); router.push("/"); })}>Delete</button>
                <button type="button" className="st-link" onClick={() => setConfirmDelete(false)}>Keep it</button></>
            ) : (
              <button type="button" className="st-link" onClick={() => setConfirmDelete(true)}>Delete this design</button>
            )}
          </p>
        </section>
      </main>
    </div>
  );
}
