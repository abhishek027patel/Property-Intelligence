"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";
import { dropRoom, editRoom, EMPTY_TRACE, freeCorner, lengthIn, traceOpening, traceOps, traceRoom, traceScale, TRACE_ROOM_NAMES, type Point, type Trace } from "@pi/domain/design-trace";
import { openingLine, type DesignPatchOp, type DesignRoom } from "@pi/domain/design";
import { errorMessage } from "@/lib/designs";
import { PHOTO_BYTES } from "@/lib/photo";

type Picture = { url: string; width: number; height: number };
type Tool = "ROOM" | "DOOR" | "WINDOW";
const TOOLS: [Tool, string, string][] = [["ROOM", "Rooms", "Drag from one corner of a room to the opposite one."], ["DOOR", "Doors", "Tap on a wall where there is a door."], ["WINDOW", "Windows", "Tap on an outside wall where there is a window."]];
const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const newId = (what: string) => `${what}-${crypto.randomUUID().slice(0, 8)}`;
const metres = (mm: number) => (mm / 1000).toFixed(2).replace(/0$/, "");

/** A length that is saved when the box is left; what cannot be read goes back to what it was. */
function Length({ label, mm, onChange }: { label: string; mm: number; onChange: (mm: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const done = () => { const n = text === null ? null : lengthIn(text); if (n && n !== mm) onChange(n); setText(null); };
  return <input aria-label={label} inputMode="decimal" value={text ?? metres(mm)} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />;
}

/**
 * A home drawn over a picture of its floor plan. The picture is opened from the customer's device and stays there: only
 * the rooms, doors and windows they drew are saved, once they press the button.
 */
export default function TraceHome({ onSave, onCancel }: { onSave: (patch: DesignPatchOp[], summary: string) => Promise<void>; onCancel: () => void }) {
  const [picture, setPicture] = useState<Picture | null>(null), [scale, setScale] = useState<number | null>(null);
  const [line, setLine] = useState<[Point, Point] | null>(null), [length, setLength] = useState("");
  const [steps, setSteps] = useState<Trace[]>([EMPTY_TRACE]), [tool, setTool] = useState<Tool>("ROOM"), [drag, setDrag] = useState<[Point, Point] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null), [problem, setProblem] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const svg = useRef<SVGSVGElement>(null), title = useRef<HTMLHeadingElement>(null);
  const now = steps.at(-1)!, room = now.rooms.find((r) => r.id === chosen) ?? null, stage = !picture ? 1 : scale === null ? 2 : 3;

  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture.url); }, [picture]);
  useEffect(() => { title.current?.focus(); }, [stage]);

  function open(file: File | undefined) {
    if (!file) return;
    if (file.size > PHOTO_BYTES) return setProblem("This picture is over 30 MB. Choose a smaller one.");
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { setProblem(null); setPicture({ url, width: img.naturalWidth, height: img.naturalHeight }); };
    img.onerror = () => { URL.revokeObjectURL(url); setProblem(/pdf/i.test(file.type) ? "PDF files cannot be opened here yet. Take a screenshot of the plan and use that." : "This picture could not be opened here. Use a JPG, PNG or WebP file."); };
    img.src = url;
  }
  const step = (r: { trace: Trace } | { problem: string }, then?: () => void) => {
    if ("problem" in r) return setProblem(r.problem);
    setProblem(null); setSteps((s) => [...s, r.trace]); then?.();
  };
  /** The pointer's place on the picture, in its own dots. */
  const at = (e: PointerEvent): Point => { const m = svg.current!.getScreenCTM()!.inverse(), clamp = (v: number, most: number) => Math.min(most, Math.max(0, v)); return { x: clamp(e.clientX * m.a + m.e, picture!.width), y: clamp(e.clientY * m.d + m.f, picture!.height) }; };
  const mm = (p: Point): Point => ({ x: p.x * scale!, y: p.y * scale! });
  const usualName = () => TRACE_ROOM_NAMES.find((n) => !now.rooms.some((r) => r.name === n)) ?? `Room ${now.rooms.length + 1}`;
  const addRoom = (a: Point, b: Point) => { const id = newId("room"); step(traceRoom(now, id, usualName(), a, b), () => setChosen(id)); };

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || busy) return;
    const p = at(e);
    if (scale !== null && tool !== "ROOM") return step(traceOpening(now, newId(tool.toLowerCase()), tool, mm(p)));
    svg.current!.setPointerCapture(e.pointerId);
    setDrag([p, p]);
  };
  const move = (e: PointerEvent) => { if (drag) setDrag([drag[0], at(e)]); };
  const up = (e: PointerEvent) => {
    if (!drag) return;
    const to = at(e), [from] = drag;
    setDrag(null);
    if (scale === null) { setLine([from, to]); setProblem(null); return; }
    // A tap on a drawn room chooses it.
    const a = mm(from), b = mm(to);
    if (Math.hypot(a.x - b.x, a.y - b.y) < 200) return setChosen(now.rooms.find((r) => a.x >= r.x && a.x <= r.x + r.width && a.y >= r.y && a.y <= r.y + r.depth)?.id ?? null);
    addRoom(a, b);
  };
  const key = (e: KeyboardEvent, r: DesignRoom) => {
    const by = KEYS[e.key];
    if (!by) return;
    e.preventDefault();
    const n = e.shiftKey ? 1000 : 100;
    step(editRoom(now, r.id, { x: r.x + by[0] * n, y: r.y + by[1] * n }));
  };
  function useScale(event: FormEvent) {
    event.preventDefault();
    const known = lengthIn(length), all = picture!, ends = line ?? [{ x: 0, y: 0 }, { x: all.width, y: 0 }], s = known && traceScale(ends[0]!, ends[1]!, known);
    if (!s) return setProblem(known ? "Draw a longer line, or check the length." : "Write the length as 3.6 m, 3600 mm or 11 ft 10 in.");
    setProblem(null); setScale(s);
  }
  async function save() {
    const made = traceOps(now);
    if ("problem" in made) return setProblem(made.problem);
    setBusy(true); setProblem(null);
    try { await onSave(made.ops, made.summary); } catch (e) { setProblem(errorMessage(e)); setBusy(false); }
  }

  const k = scale ?? 1, thick = picture ? Math.max(picture.width, picture.height) / 300 : 1, shown = drag ?? (scale === null ? line : null);
  // Rooms added without drawing may stand beside the picture.
  const right = picture ? Math.max(picture.width, ...now.rooms.map((r) => (r.x + r.width) / k)) : 0, bottom = picture ? Math.max(picture.height, ...now.rooms.map((r) => (r.y + r.depth) / k)) : 0;
  return (
    <main className="st-trace">
      <h1 ref={title} tabIndex={-1}>{stage === 1 ? "Start from your floor plan" : stage === 2 ? "Mark one length you know" : "Draw the rooms"}</h1>
      {stage === 1 && (
        <>
          <p>Choose a photo or screenshot of the plan. You then draw the rooms over it, so nothing is guessed. The picture stays on this device; only the rooms you draw are saved.</p>
          <label className="st-button st-file">Choose the picture<input type="file" accept="image/*" onChange={(e) => open(e.target.files?.[0])} /></label>
        </>
      )}
      {stage === 2 && (
        <form className="st-trace-form" onSubmit={useScale}>
          <p>Drag a line along a wall whose length is printed on the plan. The longer the line, the more exact the rooms.</p>
          <label>{line ? "Length of your line" : "Or the width of the whole picture"}<input value={length} placeholder="3.6 m or 11 ft 10 in" onChange={(e) => setLength(e.target.value)} /></label>
          <button type="submit" className="st-button" disabled={!length.trim()}>Use this length</button>
        </form>
      )}
      {stage === 3 && (
        <>
          <div className="st-look" role="group" aria-label="What to add">{TOOLS.map(([t, name]) => <button key={t} type="button" aria-pressed={tool === t} onClick={() => setTool(t)}>{name}</button>)}</div>
          <p>{TOOLS.find(([t]) => t === tool)![2]}{tool === "ROOM" ? " Then give its name and, if they are printed, its exact sizes. An L-shaped room is two rooms." : ""}</p>
        </>
      )}
      {picture && (
        <div className="st-canvas">
          <svg ref={svg} className="st-tracer" viewBox={`0 0 ${right} ${bottom}`} role="group" aria-label="Your floor plan" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
            <image href={picture.url} width={picture.width} height={picture.height} opacity={stage === 3 ? 0.55 : 1} />
            {now.rooms.map((r) => (
              <g key={r.id}>
                <rect className="st-traced" x={r.x / k} y={r.y / k} width={r.width / k} height={r.depth / k} strokeWidth={thick * (r.id === chosen ? 1.8 : 1)} data-chosen={r.id === chosen || undefined}
                  role="button" tabIndex={0} aria-pressed={r.id === chosen} aria-label={`${r.name}, ${metres(r.width)} by ${metres(r.depth)} m. Arrow keys move it.`} onFocus={() => setChosen(r.id)} onKeyDown={(e) => key(e, r)} />
                {[r.name, `${metres(r.width)} × ${metres(r.depth)} m`].map((t, n) => <text key={n} aria-hidden="true" x={r.x / k + thick * 3} y={r.y / k + thick * (9 + n * 8)} fontSize={thick * 7} strokeWidth={thick * 2}>{t}</text>)}
              </g>
            ))}
            {now.openings.map((o) => { const l = openingLine(o, now.rooms.find((r) => r.id === o.roomId)!), p = l.across === "x" ? { x1: l.from, x2: l.to, y1: l.at, y2: l.at } : { x1: l.at, x2: l.at, y1: l.from, y2: l.to }; return <line key={o.id} x1={p.x1 / k} x2={p.x2 / k} y1={p.y1 / k} y2={p.y2 / k} stroke={o.kind === "DOOR" ? "#F97316" : "#22D3EE"} strokeWidth={thick * 2.6} pointerEvents="none" />; })}
            {shown && scale === null && <line x1={shown[0].x} y1={shown[0].y} x2={shown[1].x} y2={shown[1].y} stroke="#3B82F6" strokeWidth={thick * 1.6} />}
            {drag && scale !== null && <rect x={Math.min(drag[0].x, drag[1].x)} y={Math.min(drag[0].y, drag[1].y)} width={Math.abs(drag[0].x - drag[1].x)} height={Math.abs(drag[0].y - drag[1].y)} fill="#3B82F6" fillOpacity={0.25} stroke="#3B82F6" strokeWidth={thick} />}
          </svg>
        </div>
      )}
      <p className={problem ? "st-error" : "sr-only"} role="status">{problem ?? (stage === 3 ? `${now.rooms.length} rooms, ${now.openings.length} doors and windows.` : "")}</p>
      {stage === 3 && now.rooms.length > 0 && (
        <ul className="st-trace-rooms" aria-label="Rooms">
          {now.rooms.map((r) => (
            <li key={r.id} data-chosen={r.id === room?.id || undefined}>
              <input aria-label="Room name" list="st-room-names" value={r.name} maxLength={60} onFocus={() => setChosen(r.id)} onChange={(e) => { const next = editRoom(now, r.id, { name: e.target.value }); if ("trace" in next) setSteps((s) => [...s.slice(0, -1), next.trace]); }} />
              <Length label={`${r.name}, across, in metres`} mm={r.width} onChange={(width) => step(editRoom(now, r.id, { width }))} /> × <Length label={`${r.name}, down, in metres`} mm={r.depth} onChange={(depth) => step(editRoom(now, r.id, { depth }))} /> m
              <button type="button" className="st-link" aria-label={`Remove ${r.name}`} onClick={() => step({ trace: dropRoom(now, r.id) })}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <datalist id="st-room-names">{TRACE_ROOM_NAMES.map((n) => <option key={n} value={n} />)}</datalist>
      <div className="st-chips">
        {stage === 3 && <button type="button" className="st-button" disabled={busy || !now.rooms.length} onClick={() => void save()}>{busy ? "Saving…" : "Make this my design"}</button>}
        {stage === 3 && <button type="button" className="st-chip" disabled={busy || steps.length < 2} onClick={() => { setProblem(null); setSteps((s) => s.slice(0, -1)); }}>Undo</button>}
        {stage === 3 && <button type="button" className="st-chip" disabled={busy} onClick={() => { const c = freeCorner(now); addRoom(c, { x: c.x + 3000, y: c.y + 3000 }); }}>Add a 3 × 3 m room</button>}
        {stage > 1 && <button type="button" className="st-link" disabled={busy} onClick={() => { setPicture(null); setScale(null); setLine(null); setSteps([EMPTY_TRACE]); setProblem(null); }}>Use another picture</button>}
        <button type="button" className="st-link" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </main>
  );
}
