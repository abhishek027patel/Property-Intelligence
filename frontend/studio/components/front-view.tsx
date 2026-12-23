"use client";

import type { DesignData, DesignItem, ModuleType, StylePalette } from "@pi/domain/design";
import { finishColour, paletteFor } from "@pi/domain/design-requests";
import { fitOf, fitText, loftHeight, MODULE_NAMES, wallCabinets, WALL_CABINET } from "@pi/domain/design-modules";

const LINE = "#3F3F46";

/** One module, drawn as you stand in front of it. y0 is its top, h its height. */
function Module({ type, x, y0, w, h, p }: { type: ModuleType; x: number; y0: number; w: number; h: number; p: StylePalette }) {
  const inside = (f: number) => y0 + h * f;
  const rail = (y: number) => <line x1={x + 60} x2={x + w - 60} y1={y} y2={y} stroke={LINE} strokeWidth={22} />;
  const hangers = (y: number, length: number) => Array.from({ length: Math.max(2, Math.floor((w - 160) / 90)) }, (_, n) => <line key={n} x1={x + 90 + n * 90} x2={x + 90 + n * 90} y1={y} y2={y + length} stroke={LINE} strokeOpacity={0.45} strokeWidth={14} />);
  const drawers = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => {
    const top = inside(from) + ((inside(to) - inside(from)) / n) * i, dh = (inside(to) - inside(from)) / n;
    return <g key={i}><rect x={x + 25} y={top + 12} width={w - 50} height={dh - 24} fill={p.wood} stroke={LINE} strokeWidth={8} /><line x1={x + w / 2 - 60} x2={x + w / 2 + 60} y1={top + dh / 2} y2={top + dh / 2} stroke={LINE} strokeWidth={16} /></g>;
  });
  const shelves = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => { const y = inside(from + ((to - from) * (i + 1)) / (n + 1)); return <line key={i} x1={x} x2={x + w} y1={y} y2={y} stroke={LINE} strokeWidth={16} />; });
  const doors = () => <>{w > 500 && <line x1={x + w / 2} x2={x + w / 2} y1={y0} y2={y0 + h} stroke={LINE} strokeWidth={8} />}<line x1={x + (w > 500 ? w / 2 - 40 : w - 50)} x2={x + (w > 500 ? w / 2 - 40 : w - 50)} y1={inside(0.15)} y2={inside(0.35)} stroke={LINE} strokeWidth={16} /></>;
  return (
    <g>
      <rect x={x} y={y0} width={w} height={h} fill={p.wood} fillOpacity={type === "FILLER" ? 0.5 : 0.85} stroke={LINE} strokeWidth={12} />
      {type === "HANGING" && <>{rail(inside(0.1))}{hangers(inside(0.1), h * 0.42)}{shelves(0.62, 1, 1)}</>}
      {type === "LONG" && <>{rail(inside(0.08))}{hangers(inside(0.08), h * 0.68)}</>}
      {type === "SHELVES" && shelves(0, 1, 5)}
      {type === "INNER_DRAWERS" && <>{rail(inside(0.1))}{hangers(inside(0.1), h * 0.38)}{drawers(0.62, 1, 3)}</>}
      {type === "DRAWERS" && drawers(0, 1, 3)}
      {(type === "CUPBOARD" || type === "SINK" || type === "HOB") && doors()}
    </g>
  );
}

/**
 * A wardrobe or kitchen counter from the front, open, drawn to scale from the design (SSOT 137.4). Left and right are as
 * you stand in front of it. A picture of the parts, not a workshop drawing.
 */
export default function FrontView({ data, item }: { data: DesignData; item: DesignItem }) {
  const fit = fitOf(data, item);
  if (!fit) return null;
  const style = paletteFor(data.style), p = { ...style, wood: finishColour(item.finish) ?? style.wood }, room = data.rooms.find((r) => r.id === item.roomId), wardrobe = item.type === "WARDROBE";
  const loft = wardrobe && fit.above ? loftHeight(item, room) : 0, over = wallCabinets(data, item, fit);
  const top = wardrobe ? item.height + loft : over.length ? WALL_CABINET.from + WALL_CABINET.height : item.height + 260, label = 110, y = (up: number) => top - up;
  const lefts = fit.modules.map((_, n) => fit.modules.slice(0, n).reduce((s, m) => s + m.width, 0));
  const text = fitText(data, item)!;
  return (
    <figure className="st-front">
      <figcaption><strong>{item.name}, from the front</strong> {item.width} × {item.height} mm{item.finish ? `, ${item.finish}` : ""}</figcaption>
      <svg viewBox={`-40 -40 ${item.width + 80} ${top + label * 2.4 + 60}`} role="img" aria-label={text}>
        {fit.modules.map((m, n) => <Module key={n} type={m.type} x={lefts[n]!} y0={y(wardrobe ? item.height : item.height - 40)} w={m.width} h={wardrobe ? item.height : item.height - 40} p={p} />)}
        {!wardrobe && <rect x={-20} y={y(item.height)} width={item.width + 40} height={40} fill={p.stone} stroke={LINE} strokeWidth={8} />}
        {fit.modules.map((m, n) => {
          const x = lefts[n]!, c = x + m.width / 2;
          if (m.type === "SINK") return <path key={n} d={`M ${c - 30} ${y(item.height)} v -180 h 130 v 60`} fill="none" stroke="#A1A1AA" strokeWidth={26} />;
          if (m.type === "HOB") return <g key={n} fill="#A1A1AA"><rect x={c - 220} y={y(item.height) - 40} width={440} height={40} /><rect x={c - 190} y={y(item.height) - 75} width={140} height={35} /><rect x={c + 50} y={y(item.height) - 75} width={140} height={35} /></g>;
          return null;
        })}
        {loft > 0 && lefts.map((x, n) => <rect key={n} x={x} y={0} width={fit.modules[n]!.width} height={loft} fill={p.wood} fillOpacity={0.85} stroke={LINE} strokeWidth={12} />)}
        {over.map((o) => <Module key={o.from} type="SHELVES" x={o.from} y0={y(WALL_CABINET.from + WALL_CABINET.height)} w={o.to - o.from} h={WALL_CABINET.height} p={p} />)}
        {wardrobe && fit.front === "SLIDING" && <g stroke="#3B82F6" strokeWidth={26}><line x1={0} x2={item.width} y1={y(0) - 13} y2={y(0) - 13} /><line x1={0} x2={item.width} y1={y(item.height) + 13} y2={y(item.height) + 13} /></g>}
        {fit.modules.map((m, n) => <text key={n} x={lefts[n]! + m.width / 2} y={top + label * 1.5} fill="#A1A1AA" fontSize={label} textAnchor="middle">{m.width}</text>)}
      </svg>
      <ol>{fit.modules.map((m, n) => <li key={n}>{MODULE_NAMES[m.type]} <small>{m.width} mm</small></li>)}</ol>
      <p>{wardrobe ? `${fit.front === "SLIDING" ? "Sliding" : "Hinged"} doors${loft ? `, loft ${loft} mm high` : ""}. Say what to change, for example “Make it sliding” or “Add drawers”.` : `${fit.modules.some((m) => m.type === "SINK" || m.type === "HOB") ? "The sink and hob are a suggestion: confirm the water, drain and gas points on site. " : ""}Say what to change, for example “Add more drawers in the kitchen”.`}</p>
    </figure>
  );
}
