"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { footprint, openingLine, templateById, type DesignItem } from "@pi/domain/design";
import { STORY, STORY_PLAN } from "@pi/domain/design-story";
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

/** One home, designed by the messages that pass: the start page's answer to "what does this do?". */
export default function Story({ onStart }: { onStart: () => void }) {
  const root = useRef<HTMLDivElement>(null), [near, setNear] = useState(false), steps = STORY.length + 1;
  useEffect(() => watchStory(root.current!, steps), [steps]);
  useEffect(() => {
    // The pictures are fetched once someone scrolls this far, not by everyone who came to write a message.
    const seen = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setNear(true); seen.disconnect(); } });
    seen.observe(root.current!);
    return () => seen.disconnect();
  }, []);
  const scene = (n: number) => ({ "--i": n }) as CSSProperties;
  return (
    <section className="st-story-section" id="story" aria-labelledby="story-title">
      <h2 id="story-title">See a home take shape</h2>
      <div className="st-story" ref={root} style={{ "--steps": steps } as CSSProperties}>
      {STORY.map((s, n) => (
        <div key={s.id} className="st-story-step">
          <figure className="st-scene" style={scene(n)}>
            {s.picture === null ? <PlanPicture /> : (
              <>
                {/* Two shapes of the same picture, made ready for their size: the image service has nothing to add. */}
                <picture>
                  <source media="(max-aspect-ratio: 1/1)" srcSet={near ? `/story/${s.id}-tall.webp` : undefined} width={900} height={1350} />
                  { }
                  <img src={near ? `/story/${s.id}.webp` : undefined} alt={s.picture} width={1600} height={900} decoding="async" />
                </picture>
                <figcaption>Conceptual image, made in the Studio</figcaption>
              </>
            )}
          </figure>
          <div className="st-story-say">
            <p className="st-you"><span className="sr-only">Message: </span>{s.message}</p>
            <p className="st-reply note"><span className="sr-only">Studio: </span>{s.reply}</p>
          </div>
        </div>
      ))}
      <div className="st-story-step">
        <figure className="st-scene last" style={scene(STORY.length)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={near ? "/story/home.webp" : undefined} alt="The whole home from above, without its roof: every room furnished as designed." width={1600} height={900} decoding="async" />
          <figcaption>Conceptual image, made in the Studio</figcaption>
        </figure>
        <div className="st-story-say end">
          <h2>Every room, from one conversation</h2>
          <p>Each message is saved as its own version, so you can always go back. Room sizes are estimates until you add your own.</p>
          <button type="button" className="st-button" onClick={onStart}>Start designing</button>
        </div>
      </div>
      </div>
    </section>
  );
}
