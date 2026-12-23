"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { DesignData } from "@pi/domain/design";
import { TIMES, type TimeOfDay } from "@pi/domain/design-lights";
import { HomeDrawing, type LoadModel } from "./draw.ts";
import { homeScene, type SceneProduct } from "./scene.ts";

export type { LoadModel, SceneProduct };
export type ImageView = { roomId: string | null; roof: boolean; camera: ReturnType<HomeDrawing["view"]> };
const NONE: readonly SceneProduct[] = [];

type Props = {
  data: DesignData;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** How to look at it: not part of the design. */
  time: TimeOfDay;
  onTime: (time: TimeOfDay) => void;
  /** An old version: look, but do not choose. */
  readOnly?: boolean;
  /** Catalogue products the design uses, and how to get their 3D files. Read once, when 3D opens. */
  products?: readonly SceneProduct[];
  load?: LoadModel;
  /** Asks for a photo-quality image of what is on screen. Without it there is no button. */
  onImage?: (view: ImageView) => void;
  /** Said when this device cannot show 3D. */
  fallback: string;
};

const TIME_NAMES: Record<TimeOfDay, string> = { DAY: "Day", EVENING: "Evening", NIGHT: "Night" };

/**
 * The design in 3D (SSOT 137.4). It draws the data it is given and keeps no copy, so a change in the chat shows here and
 * on the plan at once. The plan stays the accessible version: every item there is a button. Styles (pi3d-…) are the app's.
 */
export default function View3D({ data, selectedId, onSelect, time, onTime, products = NONE, load, onImage, readOnly = false, fallback }: Props) {
  const host = useRef<HTMLDivElement>(null), drawing = useRef<HomeDrawing | null>(null), select = useRef(onSelect), first = useRef(load);
  const [failed, setFailed] = useState(false), [room, setRoom] = useState<string | null>(null), [roof, setRoof] = useState(false);
  // Only a wardrobe looks different when it is chosen: its doors open.
  const open = data.items.find((i) => i.id === selectedId && i.type === "WARDROBE")?.id ?? null;
  const scene = useMemo(() => homeScene(data, open, products), [data, open, products]);
  const here = data.rooms.some((r) => r.id === room) ? room : null;

  useEffect(() => { select.current = (id) => !readOnly && onSelect(id); }, [onSelect, readOnly]);
  useEffect(() => {
    try {
      drawing.current = new HomeDrawing(host.current!, { onSelect: (id) => select.current(id), onLost: () => setFailed(true), still: matchMedia("(prefers-reduced-motion: reduce)").matches, load: first.current });
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- whether this device can draw 3D is known only by trying
      setFailed(true);
    }
    return () => { drawing.current?.dispose(); drawing.current = null; };
  }, []);
  useEffect(() => drawing.current?.show(scene), [scene]);
  useEffect(() => drawing.current?.select(selectedId), [selectedId]);
  useEffect(() => drawing.current?.setTime(time), [time]);

  if (failed) return <p className="pi3d-failed" role="status">{fallback}</p>;
  const go = (id: string | null) => { setRoom(id); drawing.current?.goTo(id); };
  return (
    <section className="pi3d" aria-label="3D view">
      <div className="pi3d-stage" ref={host} role="img" aria-label={`The design in 3D, ${here ? `standing in ${data.rooms.find((r) => r.id === here)!.name}` : "seen from above"}. Everything in it is also on the plan.`} />
      <div className="pi3d-move" role="group" aria-label="Move the camera">
        <button type="button" aria-label="Turn left" onClick={() => drawing.current?.turn(here ? 0.4 : -0.4)}>⟲</button>
        <button type="button" aria-label="Turn right" onClick={() => drawing.current?.turn(here ? -0.4 : 0.4)}>⟳</button>
        <button type="button" aria-label="Closer" onClick={() => drawing.current?.zoom(0.2)}>+</button>
        <button type="button" aria-label="Further away" onClick={() => drawing.current?.zoom(-0.25)}>−</button>
      </div>
      <div className="pi3d-rooms" role="group" aria-label="Where to look from">
        <button type="button" aria-pressed={!here} onClick={() => go(null)}>Whole home</button>
        {data.rooms.map((r) => <button key={r.id} type="button" aria-pressed={here === r.id} onClick={() => go(r.id)}>{r.name}</button>)}
        <button type="button" onClick={() => onTime(TIMES[(TIMES.indexOf(time) + 1) % TIMES.length]!)}>Time: {TIME_NAMES[time]}</button>
        {!here && <button type="button" aria-pressed={roof} onClick={() => { setRoof(!roof); drawing.current?.setRoof(!roof); }}>Roof</button>}
        {onImage && <button type="button" onClick={() => { if (drawing.current) onImage({ roomId: here, roof, camera: drawing.current.view() }); }}>Photo-quality image</button>}
      </div>
    </section>
  );
}
