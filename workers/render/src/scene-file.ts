/**
 * What Blender is given: the scene of the 3D view (@pi/design-3d/scene) as JSON, its floors and tiles as
 * pictures, and where the camera stands. All the deciding happens here, in the code the Studio uses too; scene.py only
 * draws. So the image shows the same furniture, finishes and lights as the 3D view.
 */
import { homeScene, TIME_LOOK, type Block, type Face, type Scene, type SceneProduct } from "@pi/design-3d/scene";
import { drawFinish, drawTexture, hasPattern, pictureSize, type FullFinish, type Picture } from "@pi/design-3d/patterns";
import type { DesignData } from "@pi/domain/design";
import { detailOf, onItem, onWalls } from "./detail.ts";
import { RENDER_LABEL, RENDER_SIZE, type RenderCamera, type RenderView } from "@pi/domain/design-renders";

export type RenderJob = { id: string; lease: string; data: DesignData; view: RenderView; products: SceneProduct[] };
export type SceneFile = { json: Record<string, unknown>; /** Raw dots by name: 4 numbers for each dot, or 1. */ pictures: Record<string, { size: number; dots: Uint8Array }>; /** Products whose 3D file is needed. */ models: string[] };

const OUT: Record<Exclude<Face, null>, [number, number]> = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
type V = [number, number, number];
const unit = (v: V): V => { const l = Math.hypot(...v) || 1; return v.map((n) => n / l) as V; };

/** The view the Studio opens with: standing in a room, above the home without its roof, or in front of the house. */
export function usualCamera(scene: Scene, view: Pick<RenderView, "roomId" | "roof">): RenderCamera {
  const r = scene.rooms.find((x) => x.id === view.roomId);
  if (r) return { eye: [r.stand.x, r.stand.y, r.stand.z], at: [r.look.x, r.look.y, r.look.z], fov: 56 };
  const { x, z, width, depth, height } = scene.bounds, half = Math.hypot(width, depth, height) / 2, fov = 45, v = ((fov / 2) * Math.PI) / 180;
  const at: V = [x, height * 0.25, z], way = unit(view.roof ? [0.8, 0.5, 1] : [0.38, 1.5, 0.72]), far = (half / Math.sin(v)) * 0.92;
  return { eye: at.map((n, i) => n + way[i]! * far) as V, at, fov };
}

export function sceneFile(job: Pick<RenderJob, "data" | "view" | "products">, quality: { samples: number; width?: number; height?: number; /** Items that are also drawn apart, for a page that moves them on their own. */ near?: string[] }): SceneFile {
  const { data, view, products } = job, scene = homeScene(data, null, products), camera = view.camera ?? usualCamera(scene, view), look = TIME_LOOK[view.time];
  // Inside a room, or with its roof on, the home is closed. Seen from above it has no ceilings, and walls in the way are not shown.
  const covered = view.roomId !== null || view.roof, { x, z, width, depth } = scene.bounds;
  const inTheWay = (f: Face) => !covered && f !== null && (camera.eye[0] - x) * OUT[f][0] + (camera.eye[2] - z) * OUT[f][1] > (OUT[f][0] ? width : depth) / 2;

  const pictures: SceneFile["pictures"] = {}, finishes = new Map<string, Record<string, unknown>>();
  const keep = (name: string, p: Picture) => {
    pictures[name] = { size: p.size, dots: p.colour };
    pictures[`${name}-height`] = { size: p.size, dots: p.height };
    return { picture: name, heights: `${name}-height`, width: p.width, depth: p.depth };
  };
  const finish = (f: FullFinish) => {
    const key = JSON.stringify(f), had = finishes.get(key);
    if (had) return had;
    const size = pictureSize(f), made = { colour: f.colours[0], roughness: Math.max(0.08, 0.95 - 0.85 * f.shine), ...(hasPattern(f) ? { ...keep(`finish-${finishes.size}`, drawFinish(f, 1536)), ...size } : {}) };
    finishes.set(key, made);
    return made;
  };
  const sheets = scene.sheets.filter((s) => covered || s.part !== "ceiling").map((s) => ({ at: s.at, u: s.u, v: s.v, n: s.n, w: s.w, h: s.h, finish: finish(s.finish) }));

  // From outside, the rooms behind the windows are furnished but not decorated.
  const seen = view.roomId === null ? (view.roof ? [] : data.rooms) : data.rooms.filter((r) => r.id === view.roomId);
  const models = [...new Set(scene.items.flatMap((i) => (i.model ? [i.model.productId] : [])))];
  const [wx, wz] = OUT[scene.west], high = (look.height * Math.PI) / 180, flat = view.time === "EVENING" ? unit([wx + wz * 0.35, 0, wz - wx * 0.35]) : unit([-0.62, 0, 0.78]);
  const lamps = Object.values(scene.glow).flatMap((g) => g.sources);
  return {
    pictures, models,
    json: {
      size: [quality.width ?? RENDER_SIZE.width, quality.height ?? RENDER_SIZE.height], samples: quality.samples, label: `${RENDER_LABEL}. Not a photo of the finished home. Small decoration is added.`,
      camera, covered, time: view.time,
      sun: { way: [flat[0] * Math.cos(high), Math.sin(high), flat[2] * Math.cos(high)], colour: look.sun, power: look.power }, sky: look.sky,
      grain: { wood: keep("wood", drawTexture("wood", 512)), fabric: keep("fabric", drawTexture("fabric", 512)) },
      shell: [
        ...[...scene.walls, ...scene.openings].map((w) => ({ ...w.block, hidden: inTheWay(w.face) })),
        ...scene.rooms.flatMap((r): (Block & { hidden: boolean })[] => [{ ...r.floor, hidden: false }, ...(covered && r.ceiling ? [{ ...r.ceiling, hidden: false }] : [])]),
        // The house stands on the ground: a plain base under every room.
        ...(covered ? scene.rooms.map((r) => ({ ...r.floor, y: -0.24, h: 0.27, w: r.floor.w + 0.2, d: r.floor.d + 0.2, colour: "#9A9DA1", hidden: false })) : []),
        ...scene.fixtures.map((f) => ({ ...f, hidden: false })),
      ],
      items: scene.items.map((i, n) => {
        const item = data.items[n]!;
        return { x: i.x, z: i.z, up: i.up, turn: i.turn, blocks: i.blocks, model: i.model, detail: detailOf(data, item, n, view.time), decor: seen.some((r) => r.id === i.roomId) ? onItem(data, item, n, view.time) : [], near: quality.near?.includes(i.id) ?? false };
      }),
      decor: onWalls(data, seen, scene.sheets), layers: Boolean(quality.near?.length), inside: view.roomId !== null,
      sheets, lamps,
    },
  };
}
