"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { footprint, openingLine, templateById, type DesignItem } from "@pi/domain/design";
import { STORY, STORY_PICTURES, STORY_PLAN } from "@pi/domain/design-story";
import { paletteFor } from "@pi/domain/design-style";
import { watchStory } from "@pi/web-motion/story";

const PLAN = templateById(STORY_PLAN)!.data, LOOK = paletteFor({ name: "Calm light oak", notes: "" });
/** When a part appears: a share of the first step. */
const from = (d: number) => ({ "--d": d.toFixed(3) }) as CSSProperties;

/** The plan of the starting home, drawn from its data: walls first, then floors, doors and windows, then furniture. */
function PlanPicture() {
  const { rooms, openings, items } = PLAN, w = Math.max(...rooms.map((r) => r.x + r.width)), h = Math.max(...rooms.map((r) => r.y + r.depth)), t = 110;
  const colour = (i: DesignItem) => (/^(SOFA|BED_)/.test(i.type) ? LOOK.fabric : i.type === "KITCHEN_COUNTER" ? LOOK.stone : i.type === "FRIDGE" ? "#DDE1E5" : LOOK.wood);
  return (
    <svg className="st-story-plan" viewBox={`-200 -200 ${w + 400} ${h + 400}`} role="img" aria-label="The floor plan of a 2BHK: living and dining, kitchen, passage, two bedrooms and two bathrooms, with their furniture.">
      {rooms.map((r, n) => <rect key={r.id} className="st-story-part" style={from(0.34 + n * 0.02)} x={r.x} y={r.y} width={r.width} height={r.depth} fill={r.type === "BATHROOM" || r.type === "KITCHEN" ? LOOK.tile : LOOK.floor} />)}
      {rooms.flatMap((r, n) => [
        <rect key={`${r.id}n`} className="st-story-wall across" style={from(0.02 + n * 0.035)} x={r.x - t / 2} y={r.y - t / 2} width={r.width + t} height={t} />,
        <rect key={`${r.id}s`} className="st-story-wall across" style={from(0.06 + n * 0.035)} x={r.x - t / 2} y={r.y + r.depth - t / 2} width={r.width + t} height={t} />,
        <rect key={`${r.id}w`} className="st-story-wall" style={from(0.04 + n * 0.035)} x={r.x - t / 2} y={r.y - t / 2} width={t} height={r.depth + t} />,
        <rect key={`${r.id}e`} className="st-story-wall" style={from(0.08 + n * 0.035)} x={r.x + r.width - t / 2} y={r.y - t / 2} width={t} height={r.depth + t} />,
      ])}
      {openings.map((o, n) => { const l = openingLine(o, rooms.find((r) => r.id === o.roomId)!), across = l.across === "x"; return <rect key={o.id} className="st-story-part" style={from(0.46 + n * 0.008)} x={across ? l.from : l.at - t / 2 - 8} y={across ? l.at - t / 2 - 8 : l.from} width={across ? l.to - l.from : t + 16} height={across ? t + 16 : l.to - l.from} fill={o.kind === "WINDOW" ? "#22D3EE" : LOOK.floor} />; })}
      {items.map((i, n) => { const f = footprint(i); return <rect key={i.id} className="st-story-part lift" style={from(0.56 + n * 0.028)} x={f.x} y={f.y} width={f.w} height={f.h} rx={50} fill={colour(i)} stroke="#000000" strokeOpacity={0.4} strokeWidth={30} />; })}
    </svg>
  );
}

const APART = new Set(STORY_PICTURES.filter((p) => p.near.length).map((p) => p.name));
/** The step from which the camera stands where it stands in this step: a room keeps its place while it changes. */
const cameraFrom = (n: number): number => { const at = (i: number) => JSON.stringify(STORY_PICTURES.find((p) => p.name === STORY[i]?.id)?.view.camera ?? i); return n > 0 && at(n - 1) === at(n) ? cameraFrom(n - 1) : n; };

/** One home, designed by the messages that pass: the start page's answer to "what does this do?". */
export default function Story({ onStart }: { onStart: () => void }) {
  const root = useRef<HTMLDivElement>(null), steps = STORY.length + 1;
  /** Pictures are fetched a step ahead of the reader, not by everyone who came to write a message. */
  const [ready, setReady] = useState(0);
  useEffect(() => watchStory(root.current!, steps), [steps]);
  useEffect(() => {
    const seen = new IntersectionObserver((e) => { const far = Math.max(0, ...e.filter((x) => x.isIntersecting).map((x) => Number((x.target as HTMLElement).dataset.step) + 1)); setReady((had) => Math.max(had, far)); }, { rootMargin: "150% 0px" });
    for (const x of root.current!.querySelectorAll("[data-step]")) seen.observe(x);
    return () => seen.disconnect();
  }, []);
  const scene = (n: number) => ({ "--i": n, "--c": cameraFrom(n) }) as CSSProperties;
  /** Two shapes of the same picture, made ready for their size: the image service has nothing to add. */
  const layer = (name: string, n: number, alt: string, kind: "far" | "near") => (
    <picture className={kind}>
      <source media="(max-aspect-ratio: 1/1)" srcSet={n < ready ? `/story/${name.replace(/(-near)?$/, "-tall$1")}.webp` : undefined} width={800} height={1200} />
      <img src={n < ready ? `/story/${name}.webp` : undefined} alt={alt} width={1600} height={900} decoding="async" />
    </picture>
  );
  return (
    <section className="st-story-section" id="story" aria-labelledby="story-title">
      <h2 id="story-title">See a home take shape</h2>
      <div className="st-story" ref={root} style={{ "--steps": steps } as CSSProperties}>
      {STORY.map((s, n) => (
        <div key={s.id} className="st-story-step">
          <figure className="st-scene" style={scene(n)}>
            {s.picture === null ? <PlanPicture /> : (
              <>
                {layer(s.id, n, s.picture, "far")}
                {/* The furniture in front, on its own: it comes closer than the room behind it. */}
                {APART.has(s.id) && layer(`${s.id}-near`, n, "", "near")}
                <figcaption>Conceptual image. Small decoration is added.</figcaption>
              </>
            )}
          </figure>
          <div className="st-story-say" data-step={n} style={scene(n)}>
            <p className="st-you"><span className="sr-only">Message: </span>{s.message}</p>
            <p className="st-reply note"><span className="sr-only">Studio: </span>{s.reply}</p>
          </div>
        </div>
      ))}
      <div className="st-story-step">
        <figure className="st-scene last" style={scene(STORY.length)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={STORY.length < ready ? "/story/home.webp" : undefined} alt="The whole home from above, without its roof: every room furnished as designed." width={1600} height={900} decoding="async" />
          <figcaption>Conceptual image. Small decoration is added.</figcaption>
        </figure>
        <div className="st-story-say end" data-step={STORY.length} style={scene(STORY.length)}>
          <h2>Every room, from one conversation</h2>
          <p>Each message is saved as its own version, so you can always go back. Room sizes are estimates until you add your own.</p>
          <button type="button" className="st-button" onClick={onStart}>Start designing</button>
        </div>
      </div>
      </div>
    </section>
  );
}
