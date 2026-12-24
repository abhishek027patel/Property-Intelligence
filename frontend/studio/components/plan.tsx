"use client";

import type { ReactNode } from "react";
import { footprint, openingLine as lineOf, wallLine, type DesignData, type DesignItem, type DesignOpening, type DesignRoom, type ItemType, type StylePalette, type Wall } from "@pi/domain/design";
import { moduleRects } from "@pi/domain/design-modules";
import { ownColours, paletteFor } from "@pi/domain/design-style";
import { fullFinish, surfaceOf } from "@pi/domain/design-surfaces";

type Box = { x: number; y: number; w: number; h: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function fillFor(type: ItemType, p: StylePalette): string {
  if (/^(SOFA|ARMCHAIR|BED_|RUG)/.test(type)) return p.fabric;
  if (type === "KITCHEN_COUNTER") return p.stone;
  if (/^(FRIDGE|WASHING_MACHINE|TOILET|BASIN|SHOWER|BATHTUB)$/.test(type)) return "#DDE1E5";
  if (type === "TV") return "#17181B";
  if (type === "PLANT") return "#3E6B4A";
  return p.wood;
}
/** Black or white, whichever reads better on the colour. */
function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? "#000000" : "#FFFFFF";
}

function openingLine(o: DesignOpening, r: DesignRoom) {
  const l = lineOf(o, r);
  return l.across === "x" ? { x1: l.from, x2: l.to, y1: l.at, y2: l.at } : { x1: l.at, x2: l.at, y1: l.from, y2: l.to };
}

/** A place for the room's name that no item covers; bottom left when the room is full. */
function labelSpot(r: DesignRoom, items: Box[], w: number, h: number): Box {
  const pad = 120;
  for (let y = r.y + pad; y + h <= r.y + r.depth - pad; y += 150)
    for (let x = r.x + pad; x + w <= r.x + r.width - pad; x += 200) if (!items.some((i) => hit({ x: x - 60, y: y - 60, w: w + 120, h: h + 120 }, i))) return { x, y, w, h };
  return { x: r.x + pad, y: r.y + r.depth - pad - h, w, h };
}

type Props = { data: DesignData; selectedId: string | null; onSelect: (id: string | null) => void; readOnly?: boolean;
  /** Items a report finding is about: marked, never blocked. */
  flagged?: ReadonlySet<string>;
  /** Walls a report finding is about. */
  walls?: readonly { roomId: string; wall: Wall }[];
  /** Free space around the plan in mm, and what is drawn over it (arranging rooms). */
  margin?: number;
  children?: ReactNode;
};

/** The design drawn to scale from its data (SSOT 137.4): one unit is one millimetre. Items are buttons. */
export default function Plan({ data, selectedId, onSelect, readOnly = false, flagged, walls = [], margin = 160, children }: Props) {
  if (!data.rooms.length) return <p className="st-muted st-empty">This plan has no rooms yet.</p>;
  const p = paletteFor(data.style);
  const x0 = Math.min(...data.rooms.map((r) => r.x)), y0 = Math.min(...data.rooms.map((r) => r.y));
  const w = Math.max(...data.rooms.map((r) => r.x + r.width)) - x0, h = Math.max(...data.rooms.map((r) => r.y + r.depth)) - y0;
  const m = margin, fs = Math.max(w, h) * 0.0185, wall = Math.max(w, h) * 0.011;
  const boxes = new Map(data.items.map((i) => [i.id, footprint(i)]));
  // Rugs lie under everything else, and a TV hangs over it.
  const layer = (i: DesignItem) => (i.type === "RUG" ? 0 : i.type === "TV" ? 2 : 1), items = [...data.items].sort((a, b) => layer(a) - layer(b));
  const rooms = new Map(data.rooms.map((r) => [r.id, r]));

  const floorOf = (r: DesignRoom) => fullFinish(surfaceOf(r, "floor", p).finish).colours[0];

  const draw = (i: DesignItem) => {
    const b = boxes.get(i.id)!, own = ownColours(i), fill = (i.type === "KITCHEN_COUNTER" ? null : /^BED_/.test(i.type) ? own.cloth : own.cloth ?? own.wood) ?? fillFor(i.type, p), on = i.id === selectedId;
    const upright = b.h > b.w * 1.2, along = upright ? b.h : b.w, across = upright ? b.w : b.h;
    const size = Math.min(fs * 0.9, across * 0.5), fits = i.name.length * size * 0.56 < along * 0.94 && size > fs * 0.55;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    return (
      <g
        key={i.id} className="st-item" role="button" tabIndex={readOnly ? -1 : 0} aria-pressed={on} aria-disabled={readOnly || undefined}
        aria-label={`${i.name} in ${rooms.get(i.roomId)?.name ?? "the plan"}, ${i.width} by ${i.depth} mm${i.status === "EXISTING" ? ", yours" : ""}${flagged?.has(i.id) ? ", see the report note" : ""}`}
        onClick={() => !readOnly && onSelect(on ? null : i.id)}
        onKeyDown={(e) => { if (!readOnly && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onSelect(on ? null : i.id); } }}
      >
        <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={50} fill={fill} stroke={on ? "#3B82F6" : "#000000"} strokeOpacity={on ? 1 : 0.45} strokeWidth={on ? wall * 0.9 : wall * 0.3} strokeDasharray={i.status === "EXISTING" && !on ? `${wall} ${wall * 0.6}` : undefined} />
        {i.type === "KITCHEN_COUNTER" && moduleRects(data, i).map((r, n) => {
          const x = r.x + r.w / 2, y = r.y + r.h / 2;
          if (r.type === "SINK") return <rect key={n} x={x - 210} y={y - 170} width={420} height={340} rx={60} fill="#DDE1E5" stroke="#000000" strokeOpacity={0.45} strokeWidth={wall * 0.25} pointerEvents="none" />;
          if (r.type === "HOB") return <g key={n} fill="none" stroke="#DDE1E5" strokeWidth={wall * 0.35} pointerEvents="none">{[[-120, -110], [120, -110], [-120, 110], [120, 110]].map(([dx, dy]) => <circle key={`${dx}${dy}`} cx={x + dx!} cy={y + dy!} r={75} />)}</g>;
          return null;
        })}
        {fits && i.type !== "KITCHEN_COUNTER" && <text x={cx} y={cy} fill={inkOn(fill)} fontSize={size} textAnchor="middle" dominantBaseline="central" transform={upright ? `rotate(-90 ${cx} ${cy})` : undefined}>{i.name}</text>}
        {flagged?.has(i.id) && (
          <g pointerEvents="none">
            <circle cx={b.x + b.w - fs * 0.4} cy={b.y + fs * 0.4} r={fs * 0.45} fill="#F97316" stroke="#000000" strokeWidth={wall * 0.2} />
            <text x={b.x + b.w - fs * 0.4} y={b.y + fs * 0.42} fill="#000000" fontSize={fs * 0.7} fontWeight={700} textAnchor="middle" dominantBaseline="central">!</text>
          </g>
        )}
      </g>
    );
  };

  return (
    <svg className="st-plan" viewBox={`${x0 - m} ${y0 - m} ${w + 2 * m} ${h + 2 * m}`} role="group" aria-label={`${data.layout === "SIDE_BY_SIDE" ? "The rooms side by side" : "Floor plan"}, drawn to scale. ${children ? "Rooms can be moved." : "Items are buttons: choose one to talk about it."}`}>
      {data.rooms.map((r) => <rect key={r.id} x={r.x} y={r.y} width={r.width} height={r.depth} fill={floorOf(r)} stroke="#F4F4F5" strokeWidth={wall} />)}
      {data.openings.map((o) => { const r = rooms.get(o.roomId); return r ? <line key={o.id} {...openingLine(o, r)} stroke={o.kind === "WINDOW" ? "#22D3EE" : p.floor} strokeWidth={wall * 1.25} /> : null; })}
      {walls.map(({ roomId, wall: side }) => {
        const r = rooms.get(roomId), l = r && wallLine(r, side);
        if (!l) return null;
        const at = l.across === "x" ? { x1: l.from, x2: l.to, y1: l.at, y2: l.at } : { x1: l.at, x2: l.at, y1: l.from, y2: l.to };
        return <line key={roomId + side} {...at} stroke="#F97316" strokeWidth={wall * 1.1} strokeDasharray={`${wall * 2.2} ${wall * 1.2}`} />;
      })}
      {items.map(draw)}
      {/* Lights hang over everything else and are listed in words under the plan. */}
      <g aria-hidden="true" pointerEvents="none" fill="#FFFFFF" stroke="#000000" strokeWidth={wall * 0.25}>
        {(data.lights ?? []).map((l) => {
          const r = rooms.get(l.roomId);
          return l.fixture === "STRIP" && r ? <rect key={l.id} x={r.x + 130} y={r.y + 130} width={Math.max(0, r.width - 260)} height={Math.max(0, r.depth - 260)} fill="none" stroke="#FFFFFF" strokeWidth={wall * 0.35} strokeDasharray={`${wall} ${wall * 0.8}`} />
            : <circle key={l.id} cx={l.x} cy={l.y} r={l.fixture === "DOWNLIGHT" ? 50 : 110} fill={l.fixture === "DOWNLIGHT" ? undefined : "none"} stroke={l.fixture === "DOWNLIGHT" ? undefined : "#FFFFFF"} strokeWidth={l.fixture === "DOWNLIGHT" ? undefined : wall * 0.4} />;
        })}
      </g>
      {data.rooms.map((r) => {
        const area = `${((r.width * r.depth) / 1e6).toFixed(1)} m²`;
        const bw = Math.max(r.name.length, area.length) * fs * 0.6, spot = labelSpot(r, [...data.items.filter((i) => i.roomId === r.id && i.type !== "RUG").map((i) => boxes.get(i.id)!)], bw, fs * 2.3);
        const floor = floorOf(r);
        // The narrow bathroom has no room for its whole name in one line: squeeze it to the wall-to-wall width.
        const max = r.width - 200, squeeze = bw > max ? max : undefined;
        return (
          <g key={r.id} fill={inkOn(floor)} aria-hidden="true" pointerEvents="none">
            <text x={spot.x} y={spot.y + fs} fontSize={fs} fontWeight={600} textLength={squeeze} lengthAdjust="spacingAndGlyphs">{r.name}</text>
            <text x={spot.x} y={spot.y + fs * 2.15} fontSize={fs * 0.9}>{area}</text>
          </g>
        );
      })}
      {children}
    </svg>
  );
}
