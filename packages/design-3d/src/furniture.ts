/**
 * What each kind of item looks like, built from simple shapes in millimetres. An item stands on the floor with its middle
 * at 0,0 and its front towards +z; left is as you stand in front of it. Shapes fill the item's own width, depth and
 * height and never go past them, so 3D shows the size that is on the plan. `above` is what hangs or stands over an item
 * (wall cabinets, a loft, a tap): it belongs to the item but not to its size.
 */
import type { DesignData, DesignItem, FitModule, StylePalette } from "@pi/domain/design";
import type { OwnColours } from "@pi/domain/design-style";
import { fitOf, loftHeight, wallCabinets, WALL_CABINET } from "@pi/domain/design-modules";

/** wood: grain over the colour; glow: a lamp, bright when the lights are on. */
export type Surface = "matte" | "wood" | "fabric" | "gloss" | "metal" | "glass" | "glow";
/** Middle and size. soft: a box with round edges; tube: standing cylinder; ball: stretched to its size. */
export type Part = { shape: "box" | "soft" | "tube" | "ball"; x: number; y: number; z: number; w: number; h: number; d: number; colour: string; surface: Surface };
export type Furniture = { body: Part[]; above: Part[] };

const WHITE = "#E8EAED", STEEL = "#AEB4BA", DARK = "#1C1D20", CHINA = "#F3F4F6";

/** The colour made lighter (f > 0) or darker (f < 0). */
export function shade(hex: string, f: number): string {
  const to = f > 0 ? 255 : 0, k = Math.abs(f);
  return "#" + [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16); return Math.round(c + (to - c) * k).toString(16).padStart(2, "0"); }).join("").toUpperCase();
}

/** own: the colours the customer chose for this item, when they can be drawn. */
export function furnitureOf(data: DesignData, item: DesignItem, palette: StylePalette, own: OwnColours, open = false): Furniture {
  const { width: W, depth: D, height: H } = item, body: Part[] = [], above: Part[] = [];
  const L = -W / 2, R = W / 2, B = -D / 2, F = D / 2;
  const woods = new Set<string>(), tone = (f: number) => { const c = shade(own.wood ?? palette.wood, f); woods.add(c); return c; };
  const wood = tone(0), cloth = own.cloth ?? palette.fabric, soft = shade(cloth, 0.12);
  // By edges: left, right, bottom, top, back, front.
  const make = (list: Part[], shape: Part["shape"], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, colour: string, surface: Surface = woods.has(colour) ? "wood" : "matte") => {
    if (x1 - x0 > 0.5 && y1 - y0 > 0.5 && z1 - z0 > 0.5) list.push({ shape, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0, d: z1 - z0, colour, surface });
  };
  type Edges = [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, colour: string, surface?: Surface];
  const box = (...e: Edges) => make(body, "box", ...e), pad = (...e: Edges) => make(body, "soft", ...e), tube = (...e: Edges) => make(body, "tube", ...e), ball = (...e: Edges) => make(body, "ball", ...e);
  const over = (...e: Edges) => make(above, "box", ...e);
  const legs = (top: number, t: number, inset: number, colour: string) => { for (const x of [L + inset, R - inset - t]) for (const z of [B + inset, F - inset - t]) box(x, x + t, 0, top, z, z + t, colour); };
  /** Fronts with a thin gap around each, and a handle. */
  const front = (list: Part[], x0: number, x1: number, y0: number, y1: number, z: number, colour: string, handle: "left" | "right" | "top" | null) => {
    make(list, "box", x0 + 3, x1 - 3, y0 + 3, y1 - 3, z - 18, z, colour);
    const m = (x0 + x1) / 2;
    if (handle === "top") make(list, "box", m - Math.min(90, (x1 - x0) / 4), m + Math.min(90, (x1 - x0) / 4), y1 - 45, y1 - 33, z, z + 14, STEEL, "metal");
    else if (handle) { const x = handle === "left" ? x0 + 38 : x1 - 50, tall = Math.min(200, (y1 - y0) / 3), y = y1 - y0 > 1200 ? (y0 + y1) / 2 - tall / 2 : y1 - tall - 60; make(list, "box", x, x + 12, y, y + tall, z, z + 14, STEEL, "metal"); }
  };
  const pair = (list: Part[], x0: number, x1: number, y0: number, y1: number, z: number, colour: string) => {
    if (x1 - x0 < 500) return front(list, x0, x1, y0, y1, z, colour, "right");
    const m = (x0 + x1) / 2;
    front(list, x0, m, y0, y1, z, colour, "right");
    front(list, m, x1, y0, y1, z, colour, "left");
  };

  switch (item.type) {
    case "SOFA": case "ARMCHAIR": {
      const arm = Math.min(190, W * 0.17), back = Math.min(230, D * 0.28), seat = Math.min(430, H * 0.55), n = item.type === "SOFA" ? Math.max(2, Math.round((W - 2 * arm) / 800)) : 1, cw = (W - 2 * arm) / n;
      legs(60, 45, 60, DARK);
      pad(L, R, 55, seat * 0.62, B, F, cloth, "fabric");
      pad(L, R, 55, H * 0.93, B, B + back * 0.7, cloth, "fabric");
      for (const x of [L, R - arm]) pad(x, x + arm, 55, Math.min(H * 0.78, seat + 190), B, F, cloth, "fabric");
      for (let i = 0; i < n; i++) {
        const x = L + arm + i * cw;
        pad(x + 6, x + cw - 6, seat * 0.6, seat, B + back * 0.8, F - 5, soft, "fabric");
        pad(x + 14, x + cw - 14, seat - 20, H, B + back * 0.55, B + back * 1.45, soft, "fabric");
      }
      break;
    }
    case "COFFEE_TABLE": case "DINING_TABLE": case "DESK": {
      const t = Math.min(40, H / 5), leg = item.type === "DINING_TABLE" ? 70 : 45;
      pad(L, R, H - t, H, B, F, wood);
      legs(H - t, leg, item.type === "DESK" ? 25 : 60, tone(-0.25));
      if (item.type === "COFFEE_TABLE") box(L + 80, R - 80, H * 0.28, H * 0.28 + 20, B + 80, F - 80, tone(-0.1));
      if (item.type === "DINING_TABLE") for (const z of [B + 85, F - 105]) box(L + 100, R - 100, H - t - 80, H - t, z, z + 20, tone(-0.15));
      if (item.type === "DESK" && W >= 900) { box(R - 430, R - 40, H - t - 330, H - t, B + 30, F - 40, tone(-0.08)); for (const i of [0, 1]) front(body, R - 430, R - 40, H - t - 165 * (i + 1), H - t - 165 * i, F - 22, wood, "top"); }
      break;
    }
    case "TV_UNIT": case "STORAGE": case "NIGHTSTAND": {
      const base = Math.min(90, H * 0.2);
      box(L + 30, R - 30, 0, base, B + 30, F - 50, DARK);
      box(L, R, base, H, B, F - 34, wood);
      const n = Math.max(1, Math.round(W / 500)), rows = item.type === "NIGHTSTAND" ? 2 : 1, w = (W - 30) / n;
      for (let i = 0; i < n; i++) for (let r = 0; r < rows; r++) front(body, L + 15 + i * w, L + 15 + (i + 1) * w, base + 10 + ((H - 30 - base) / rows) * r, base + 10 + ((H - 30 - base) / rows) * (r + 1), F - 14, tone(0.08), item.type === "STORAGE" ? "right" : "top");
      break;
    }
    case "TV":
      box(L, R, 0, H, B + D * 0.35, F - 4, "#0B0C0E", "gloss");
      box(L, R, 0, H, F - 4, F - 2, DARK);
      box(L + 12, R - 12, 18, H - 12, F - 2, F, "#050506", "gloss");
      box(L + W * 0.25, R - W * 0.25, H * 0.2, H * 0.75, B, B + D * 0.35, DARK);
      break;
    case "CHAIR": {
      const seat = Math.min(460, H * 0.55);
      legs(seat - 30, 36, 10, wood);
      pad(L, R, seat - 50, seat, B, F, cloth, "fabric");
      for (const x of [L + 10, R - 46]) box(x, x + 36, seat, H - 20, B + 10, B + 40, wood);
      pad(L, R, seat + (H - seat) * 0.42, H, B, B + 45, cloth, "fabric");
      break;
    }
    case "BED_KING": case "BED_QUEEN": case "BED_SINGLE": {
      const frame = H * 0.5, n = W > 1250 ? 2 : 1, pw = Math.min(680, (W - 160) / n), top = H - 70;
      box(L + 60, R - 60, 0, frame * 0.4, B + 60, F - 60, DARK);
      pad(L, R, frame * 0.35, frame, B, F, wood);
      box(L, R, frame * 0.35, H, B, B + 45, wood);
      pad(L + 25, R - 25, frame - 10, top, B + 45, F - 25, "#EDEEF0", "fabric");
      pad(L + 12, R - 12, frame + 10, top + 22, B + D * 0.36, F - 12, cloth, "fabric");
      pad(L + 10, R - 10, top - 30, top + 32, B + D * 0.36, B + D * 0.46, soft, "fabric");
      for (let i = 0; i < n; i++) { const m = L + (W / n) * (i + 0.5); pad(m - pw / 2, m + pw / 2, top - 15, H, B + 75, B + 465, "#F7F8F9", "fabric"); }
      break;
    }
    case "WARDROBE": {
      const fit = fitOf(data, item), base = 70, t = 20, loft = fit?.above ? loftHeight(item, data.rooms.find((r) => r.id === item.roomId)) : 0;
      const bays: FitModule[] = fit?.modules ?? Array.from({ length: Math.max(1, Math.ceil(W / 900)) }, (_, __, n = Math.max(1, Math.ceil(W / 900))) => ({ type: "HANGING" as const, width: W / n }));
      box(L + 10, R - 10, 0, base, B, F - 50, tone(-0.3));
      const doors = fit?.front === "SLIDING" ? "SLIDING" : "HINGED", inside = tone(0.35);
      if (open && fit) {
        box(L, R, base, H, B, B + 12, inside);
        box(L, R, base, base + t, B, F, wood); box(L, R, H - t, H, B, F, wood); box(L, L + t, base, H, B, F, wood);
      } else box(L, R, base, H, B, F - 20, wood);
      let x = L;
      bays.forEach((bay, n) => {
        const x1 = x + bay.width, h = H - base, at = (f: number) => base + h * f;
        if (open && fit) {
          box(x1 - t, x1, base, H, B, F, wood);
          const clothes = (y: number, long: number) => {
            box(x + t, x1 - t, y, y + 18, -10, 10, STEEL, "metal");
            const tones = ["#5B6B7F", "#8A93A0", "#3F4A5A", "#A9B2BD", "#6E7F78"], step = 85;
            for (let i = 0, cx = x + t + 50; cx < x1 - t - 60; i++, cx += step) pad(cx, cx + 42, y - long * (0.82 + 0.18 * ((i * 7) % 5) / 4), y - 15, B + 70, F - 70, tones[(i + n) % tones.length]!, "fabric");
          };
          const shelf = (f: number) => box(x + t, x1 - t, at(f), at(f) + t, B, F - 20, inside);
          const drawers = (to: number, count: number) => { for (let i = 0; i < count; i++) front(body, x + t, x1 - t, base + t + ((at(to) - base - t) / count) * i, base + t + ((at(to) - base - t) / count) * (i + 1), F - 20, wood, "top"); };
          if (bay.type === "HANGING") { clothes(at(0.9), h * 0.45); shelf(0.38); shelf(0.19); }
          if (bay.type === "LONG") clothes(at(0.9), h * 0.72);
          if (bay.type === "SHELVES") for (const f of [0.18, 0.36, 0.54, 0.72, 0.86]) shelf(f);
          if (bay.type === "INNER_DRAWERS") { clothes(at(0.9), h * 0.42); shelf(0.38); drawers(0.36, 3); }
        } else if (doors === "SLIDING") {
          // Panels run in two tracks, one behind the other.
          const z = n % 2 ? F - 14 : F;
          box(x + 2, x1 - 2, base + 5, H - 5, z - 14, z, n % 2 ? tone(0.1) : tone(0.04));
          box(x + 2, x + 22, base + 5, H - 5, z - 2, z, STEEL, "metal");
        } else pair(body, x, x1, base, H, F - 14, tone(0.05));
        if (loft) pair(above, x, x1, H, H + loft - 5, F - 14, tone(0.05));
        x = x1;
      });
      if (loft) over(L, R, H, H + loft, B, F - 32, wood);
      break;
    }
    case "BOOKSHELF": {
      const n = Math.max(2, Math.round(H / 360)), t = 24, tones = ["#4B5A6B", "#8C97A3", "#2F3B4A", "#B9C0C8", "#5F7369", "#7A6F86"];
      box(L, R, 0, H, B, B + 12, tone(-0.12));
      box(L, L + t, 0, H, B, F, wood); box(R - t, R, 0, H, B, F, wood);
      for (let i = 0; i <= n; i++) { const y = ((H - t) / n) * i; box(L, R, y, y + t, B, F, wood); }
      for (let i = 0; i < n; i++) {
        const y = ((H - t) / n) * i + t, room = (H - t) / n - t;
        for (let x = L + t + 15, k = i * 3; x < L + t + (W - 2 * t) * (i % 2 ? 0.62 : 0.86); k++) { const w = 26 + ((k * 13) % 4) * 7; box(x, x + w, y, y + room * (0.62 + ((k * 5) % 4) * 0.08), B + 20, F - 50 - ((k * 3) % 3) * 15, tones[k % tones.length]!); x += w + 2; }
      }
      break;
    }
    case "KITCHEN_COUNTER": {
      const fit = fitOf(data, item), base = 100, top = 40;
      box(L, R, 0, base, B, F - 60, DARK);
      box(L, R, base, H - top, B, F - 34, wood);
      box(L, R, H - top, H, B, F, palette.stone, "gloss");
      let x = L;
      for (const m of fit?.modules ?? [{ type: "CUPBOARD" as const, width: W }]) {
        const x1 = x + m.width, c = (x + x1) / 2, y1 = H - top - 6;
        if (m.type === "DRAWERS") for (let i = 0; i < 3; i++) front(body, x, x1, base + ((y1 - base) / 3) * i, base + ((y1 - base) / 3) * (i + 1), F - 16, wood, "top");
        else if (m.type === "FILLER") box(x, x1, base, y1, F - 34, F - 18, tone(-0.08));
        else pair(body, x, x1, base, y1, F - 16, wood);
        if (m.type === "SINK") {
          over(c - 230, c + 230, H, H + 4, -D * 0.3, D * 0.27, STEEL, "metal");
          over(c - 200, c + 200, H + 4, H + 6, -D * 0.25, D * 0.22, "#6C7278", "metal");
          make(above, "tube", c - 13, c + 13, H, H + 260, -D * 0.4, -D * 0.4 + 26, STEEL, "metal");
          over(c - 11, c + 11, H + 240, H + 262, -D * 0.4, -D * 0.05, STEEL, "metal");
        }
        if (m.type === "HOB") {
          over(c - 280, c + 280, H, H + 10, -D * 0.36, D * 0.36, "#101114", "gloss");
          for (const dx of [-135, 135]) for (const dz of [-0.17, 0.17]) make(above, "tube", c + dx - 62, c + dx + 62, H + 10, H + 28, D * dz - 62, D * dz + 62, "#3A3D42", "metal");
        }
        x = x1;
      }
      if (fit) for (const w of wallCabinets(data, item, fit)) {
        const y0 = WALL_CABINET.from, y1 = y0 + WALL_CABINET.height, z = B + WALL_CABINET.depth, n = Math.max(1, Math.round((w.to - w.from) / 600));
        over(L + w.from, L + w.to, y0, y1, B, z - 20, wood);
        for (let i = 0; i < n; i++) front(above, L + w.from + ((w.to - w.from) / n) * i, L + w.from + ((w.to - w.from) / n) * (i + 1), y0, y1, z, tone(0.05), null);
      }
      break;
    }
    case "FRIDGE": {
      const split = H * 0.66, c = own.wood ?? "#C9CED3";
      pad(L, R, 20, H, B, F - 45, shade(c, -0.12), "metal");
      box(L + 40, R - 40, 0, 25, B + 40, F - 80, DARK);
      pad(L, R, 30, split - 5, F - 50, F - 14, c, "metal"); pad(L, R, split + 5, H, F - 50, F - 14, c, "metal");
      for (const [a, b] of [[split - 420, split - 60], [split + 60, Math.min(H - 60, split + 330)]] as const) box(L + 35, L + 55, a, b, F - 14, F, STEEL, "metal");
      break;
    }
    case "WASHING_MACHINE": {
      const r = Math.min(W, H) * 0.29, y = H * 0.44;
      pad(L, R, 0, H, B, F - 25, WHITE, "gloss");
      box(L + 25, R - 25, H - 125, H - 30, F - 26, F - 20, "#C7CCD1", "gloss");
      // A door is a disc: a flat ball reads as one.
      ball(-r, r, y - r, y + r, F - 45, F - 8, STEEL, "metal");
      ball(-r * 0.78, r * 0.78, y - r * 0.78, y + r * 0.78, F - 36, F, DARK, "gloss");
      break;
    }
    case "TOILET": {
      const seat = Math.min(410, H * 0.54), tank = Math.min(190, D * 0.3);
      pad(L + W * 0.2, R - W * 0.2, 0, seat * 0.7, B + tank * 0.4, F - D * 0.22, CHINA, "gloss");
      tube(L + 5, R - 5, seat * 0.55, seat - 25, B + tank * 0.75, F, CHINA, "gloss");
      tube(L, R, seat - 25, seat + 10, B + tank * 0.75, F, shade(CHINA, -0.04), "gloss");
      pad(L, R, seat - 60, H, B, B + tank, CHINA, "gloss");
      break;
    }
    case "BASIN": {
      const bowl = Math.min(170, H * 0.25);
      box(L + 60, R - 60, 0, 80, B, F - 80, DARK);
      box(L + 40, R - 40, 80, H - bowl, B, F - 40, wood);
      pair(body, L + 40, R - 40, 80, H - bowl, F - 24, tone(0.06));
      pad(L, R, H - bowl, H - 6, B, F, CHINA, "gloss");
      tube(-W * 0.33, W * 0.33, H - 8, H, -D * 0.22, D * 0.36, "#C4CAD0", "gloss");
      make(above, "tube", -13, 13, H, H + 170, -D * 0.38, -D * 0.38 + 26, STEEL, "metal");
      over(-10, 10, H + 150, H + 170, -D * 0.38, 0, STEEL, "metal");
      break;
    }
    case "SHOWER": {
      box(L, R, 0, 40, B, F, WHITE, "gloss");
      box(L + 60, R - 60, 40, 44, B + 60, F - 60, "#CDD2D7", "gloss");
      box(L, R, 40, H, F - 10, F, "#CFE3EA", "glass");
      box(R - 10, R, 40, H, B, F - 10, "#CFE3EA", "glass");
      tube(L + 90, L + 112, 900, H - 40, B + 20, B + 42, STEEL, "metal");
      box(L + 92, L + 110, H - 60, H - 40, B + 20, B + 260, STEEL, "metal");
      tube(L + 1, L + 201, H - 75, H - 60, B + 160, B + 360, STEEL, "metal");
      break;
    }
    case "BATHTUB": {
      const t = 65;
      box(L + 30, R - 30, 0, H * 0.3, B + 30, F - 30, shade(CHINA, -0.06), "gloss");
      box(L + t, R - t, H * 0.3, H * 0.35, B + t, F - t, "#DCE1E5", "gloss");
      for (const z of [B, F - t]) pad(L, R, H * 0.2, H, z, z + t, CHINA, "gloss");
      for (const x of [L, R - t]) pad(x, x + t, H * 0.2, H, B, F, CHINA, "gloss");
      break;
    }
    case "PLANT": {
      const pot = Math.min(320, H * 0.3), s = Math.min(W, D), green = "#3E6B4A";
      tube(-s * 0.3, s * 0.3, 0, pot, -s * 0.3, s * 0.3, "#8E959C");
      tube(-14, 14, pot, H * 0.62, -14, 14, "#5A5148");
      ball(L, R, H * 0.42, H * 0.84, B, F, green, "fabric");
      ball(L * 0.75, R * 0.6, H * 0.62, H, B * 0.6, F * 0.75, shade(green, 0.12), "fabric");
      ball(L * 0.5, R, H * 0.34, H * 0.66, B * 0.9, F * 0.5, shade(green, -0.12), "fabric");
      break;
    }
    case "RUG":
      box(L, R, 0, H, B, F, cloth, "fabric");
      box(L + 90, R - 90, H, H + 1, B + 90, F - 90, soft, "fabric");
      break;
    default:
      pad(L, R, 0, H, B, F, wood);
  }
  return { body, above };
}
