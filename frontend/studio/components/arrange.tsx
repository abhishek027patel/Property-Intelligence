"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createDesignEditor, type DesignEditor } from "@pi/domain/design-editor";
import { arrangementOps, snapRoom } from "@pi/domain/design-rooms";
import type { DesignData, DesignPatchOp, DesignRoom } from "@pi/domain/design";
import Plan from "./plan";

type Step = { data: DesignData; turns: Record<string, number>; said: string };
type Drag = { id: string; x: number; y: number; dx: number; dy: number };
const KEYS: Record<string, [number, number]> = { ArrowLeft: [-100, 0], ArrowRight: [100, 0], ArrowUp: [0, -100], ArrowDown: [0, 100] };

type Props = { data: DesignData; busy: boolean; onSave: (patch: DesignPatchOp[], summary: string) => void; onCancel: () => void };

/**
 * Putting an inspected home together: drag a room (it snaps to its neighbours) or choose it and use the arrow keys.
 * Sizes never change. Nothing is saved until "Save arrangement", which makes one new version.
 */
export default function Arrange({ data, busy, onSave, onCancel }: Props) {
  const [steps, setSteps] = useState<Step[]>([{ data, turns: {}, said: "" }]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const grab = useRef<{ x: number; y: number } | null>(null);
  const now = steps.at(-1)!, room = now.data.rooms.find((r) => r.id === chosen) ?? null;
  const patch = arrangementOps(data, now.data, now.turns);

  function change(f: (ed: DesignEditor) => boolean, turned?: string) {
    const ed = createDesignEditor(now.data);
    if (!f(ed)) return setProblem(ed.notes.join(" "));
    setProblem(null);
    setSteps((s) => [...s, { data: ed.data, turns: turned ? { ...now.turns, [turned]: (now.turns[turned] ?? 0) + 1 } : now.turns, said: ed.done.join(" ") }]);
  }

  /** The pointer's place on the plan, in mm. */
  const at = (e: PointerEvent<SVGRectElement>) => {
    const m = e.currentTarget.ownerSVGElement!.getScreenCTM()!.inverse();
    return { x: e.clientX * m.a + m.e, y: e.clientY * m.d + m.f };
  };
  const down = (e: PointerEvent<SVGRectElement>, r: DesignRoom) => {
    if (e.button !== 0 || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = at(e);
    grab.current = p;
    setChosen(r.id);
    setDrag({ id: r.id, x: r.x, y: r.y, dx: p.x - r.x, dy: p.y - r.y });
  };
  const move = (e: PointerEvent<SVGRectElement>) => {
    if (!drag) return;
    const p = at(e);
    setDrag({ ...drag, ...snapRoom(now.data, drag.id, p.x - drag.dx, p.y - drag.dy) });
  };
  const up = () => {
    if (!drag) return;
    const r = now.data.rooms.find((x) => x.id === drag.id)!;
    setDrag(null);
    if (Math.abs(drag.x - r.x) > 1 || Math.abs(drag.y - r.y) > 1) change((ed) => ed.moveRoomTo(r, drag.x, drag.y));
  };
  const key = (e: KeyboardEvent, r: DesignRoom) => {
    const by = KEYS[e.key];
    if (!by) return;
    e.preventDefault();
    const n = e.shiftKey ? 10 : 1;
    change((ed) => ed.moveRoomTo(r, r.x + by[0] * n, r.y + by[1] * n));
  };

  const summary = () => {
    const names = now.data.rooms.filter((r) => patch.some((p) => "id" in p && p.id === r.id)).map((r) => r.name);
    return `Arranged ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]} on the plan.`.slice(0, 400);
  };

  return (
    <section className="st-arrange" aria-labelledby="arrange-title">
      <h2 id="arrange-title">Arrange the rooms</h2>
      <p>Drag a room until it touches its neighbour. Or choose one and use the arrow keys (Shift moves further). Sizes do not change.</p>
      <div className="st-canvas" role="region" aria-label="Plan" tabIndex={0}>
        <Plan data={now.data} selectedId={null} onSelect={() => undefined} readOnly margin={1200}>
          {now.data.rooms.map((r) => {
            const d = drag?.id === r.id ? drag : r;
            return (
              <rect
                key={r.id} className="st-room" role="button" tabIndex={0} aria-pressed={r.id === chosen} aria-label={`${r.name}, ${(r.width / 1000).toFixed(1)} by ${(r.depth / 1000).toFixed(1)} m`}
                x={d.x} y={d.y} width={r.width} height={r.depth} data-moving={drag?.id === r.id || undefined}
                onPointerDown={(e) => down(e, r)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}
                onFocus={() => setChosen(r.id)} onKeyDown={(e) => key(e, r)}
              />
            );
          })}
        </Plan>
      </div>
      <p className={problem ? "st-error" : "st-muted"} role="status">{problem ?? (now.said || "Nothing moved yet.")}</p>
      <div className="st-chips">
        <button type="button" className="st-button" disabled={busy || !patch.length} onClick={() => onSave(patch, summary())}>Save arrangement</button>
        <button type="button" className="st-chip" disabled={!room} onClick={() => room && change((ed) => ed.turnRoom(room), room.id)}>{room ? `Turn ${room.name}` : "Turn a room"}</button>
        <button type="button" className="st-chip" disabled={steps.length < 2} onClick={() => { setProblem(null); setSteps((s) => s.slice(0, -1)); }}>Undo</button>
        <button type="button" className="st-link" onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}
