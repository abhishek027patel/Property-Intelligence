/**
 * The home on the Studio's start page: real messages, the Studio's own answers, and the views its pictures were made from
 * (workers/render, `pnpm --filter @pi/render-worker start-page`). A test runs the messages through the chat rules, so the
 * page can never show an answer the Studio does not give.
 */
import type { RenderView } from "./design-renders.ts";

export type StoryStep = { id: string; message: string; reply: string; /** Null: the plan. */ picture: string | null };
export const STORY_PLAN = "2bhk";
export const STORY: readonly StoryStep[] = [
  { id: "plan", message: "A calm 2BHK in light oak", reply: "Style set to Calm light oak: light oak floor and joinery, soft grey fabric, warm lights.", picture: null },
  { id: "room", message: "Make a realistic photo of the living room", reply: "Making a photo-quality image from this version, with the same furniture and finishes as in 3D.", picture: "The living room by day: a light oak floor, white walls, a grey sofa facing a low TV unit, and sunlight on the floor." },
  { id: "change", message: "Herringbone oak floor and sage green walls in the living room. Add a rug, an armchair and a plant.", reply: "Floor of Living and dining: oak herringbone. Walls of Living and dining: sage green paint. Added a rug (2,000 mm wide), an armchair (850 mm wide) and a plant (450 mm wide).", picture: "The same room with a herringbone floor, sage green walls, a rug, an armchair and a plant." },
  { id: "evening", message: "Hang a pendant light over the dining table", reply: "Added a pendant light (warm, 2,700 K) at the dining table in Living and dining. Lights show the look only: an electrician plans the wiring.", picture: "The same room in the evening, with a warm pendant light over the dining table." },
];
/** In metres, as in the 3D view. Tall is for phones held upright. */
const WIDE = { eye: [4.7, 1.45, 4.4], at: [2.1, 0.95, 1.2], fov: 54 } as const, TALL = { eye: [4.7, 1.5, 4.4], at: [3, 0.95, 0.8], fov: 58 } as const;
const camera = (tall: boolean): RenderView["camera"] => { const c = tall ? TALL : WIDE; return { eye: [...c.eye], at: [...c.at], fov: c.fov }; };
/** Each picture: after how many messages, and from where. */
export const STORY_PICTURES: readonly { name: string; after: number; tall: boolean; view: RenderView }[] = [
  ...(["room", "change", "evening"] as const).flatMap((id) => [false, true].map((tall) => ({ name: `${id}${tall ? "-tall" : ""}`, after: STORY.findIndex((s) => s.id === id) + 1, tall, view: { roomId: "living", camera: camera(tall), roof: false, time: id === "evening" ? ("EVENING" as const) : ("DAY" as const) } }))),
  { name: "home", after: STORY.length, tall: false, view: { roomId: null, camera: null, roof: false, time: "DAY" } },
];
