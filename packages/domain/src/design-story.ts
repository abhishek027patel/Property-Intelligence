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
  { id: "room", message: "Make a realistic photo of the living room", reply: "Making a photo-quality image from this version, with the same furniture and finishes as in 3D.", picture: "The living room by day: a light oak floor, white walls, a grey sofa, a low TV unit and a dining table, with curtains at the window." },
  { id: "change", message: "Herringbone oak floor and sage green walls in the living room. Add a rug, a coffee table, an armchair, a TV and a plant. Add 4 chairs around the dining table.", reply: "Floor of Living and dining: oak herringbone. Walls of Living and dining: sage green paint. Added a rug (2,000 mm wide), a coffee table (1,200 mm wide), an armchair (850 mm wide), a TV (1,230 mm wide), a plant (450 mm wide) and 4 chairs (450 mm wide).", picture: "The same room with a herringbone floor and sage green walls, a coffee table on a rug, an armchair, a TV, a leafy plant and chairs around the dining table." },
  { id: "kitchen", message: "Make the kitchen cabinets dark green. Add a washing machine and a plant in the kitchen.", reply: "Finish of kitchen counter in Kitchen: dark green. Added a washing machine (600 mm wide) and a plant (450 mm wide).", picture: "The kitchen: dark green cabinets under a dark stone worktop, a hob with a chimney, a sink below the window, a steel refrigerator, a washing machine and a plant." },
  { id: "bedroom", message: "Add two bedside tables, a rug and a plant in the master bedroom. Make the king bed dark blue.", reply: "Added 2 bedside tables (450 mm wide), a rug (2,000 mm wide) and a plant (450 mm wide). Finish of king bed in Master bedroom: dark blue.", picture: "The master bedroom: an oak bed with a dark blue cover and pillows, a bedside table with a lamp on each side, a rug and a plant." },
  { id: "bath", message: "Add a toilet, a basin and a shower in the master bath. White metro tiles on the walls of the master bath.", reply: "Added a toilet (400 mm wide), a wash basin (600 mm wide) and a shower area (1,000 mm wide). Walls of Master bath: white metro tiles, 150 mm.", picture: "The master bath: white metro tiles, a round mirror over an oak wash basin, a toilet and a glass shower." },
  { id: "evening", message: "Hang a pendant light over the dining table", reply: "Added a pendant light (warm, 2,700 K) at the dining table in Living and dining. Lights show the look only: an electrician plans the wiring.", picture: "The living room in the evening, with a warm pendant light over the dining table." },
];
type Seen = { eye: readonly [number, number, number]; at: readonly [number, number, number]; fov: number };
/**
 * Where each room is seen from, in metres as in the 3D view. Tall is for phones held upright. near: what stands in front, drawn
 * apart too, so that it comes closer than the room behind it while the page scrolls.
 */
const LIVING = { roomId: "living", wide: { eye: [4.7, 1.45, 4.4], at: [2.1, 0.95, 1.2], fov: 54 }, tall: { eye: [4.7, 1.5, 4.4], at: [3, 0.95, 0.8], fov: 58 } } as const;
const VIEWS: Record<string, { roomId: string; wide: Seen; tall: Seen; near: readonly string[] }> = {
  room: { ...LIVING, near: ["dining"] },
  change: { ...LIVING, near: ["dining", "chair-1", "chair-2", "chair-3", "chair-4"] },
  kitchen: { roomId: "kitchen", wide: { eye: [5.85, 1.5, 2.85], at: [6.78, 0.98, 0.5], fov: 64 }, tall: { eye: [6.0, 1.5, 2.8], at: [7.3, 0.95, 0.3], fov: 62 }, near: ["washing-machine-1", "plant-2"] },
  bedroom: { roomId: "master", wide: { eye: [8.25, 1.45, 7.3], at: [5.2, 0.8, 6.55], fov: 50 }, tall: { eye: [8.1, 1.5, 7.7], at: [5.0, 0.75, 6.2], fov: 62 }, near: ["mbed"] },
  bath: { roomId: "bath1", wide: { eye: [9.75, 1.5, 7.7], at: [8.7, 1.05, 4.6], fov: 52 }, tall: { eye: [9.75, 1.5, 7.7], at: [9.05, 1.05, 4.6], fov: 58 }, near: [] },
  evening: { ...LIVING, near: ["dining", "chair-1", "chair-2", "chair-3", "chair-4"] },
};
/** Each picture: after how many messages, and from where. */
export const STORY_PICTURES: readonly { name: string; after: number; tall: boolean; near: readonly string[]; view: RenderView }[] = [
  ...Object.entries(VIEWS).flatMap(([id, v]) => [false, true].map((tall) => { const c: Seen = tall ? v.tall : v.wide; return { name: `${id}${tall ? "-tall" : ""}`, after: STORY.findIndex((s) => s.id === id) + 1, tall, near: v.near, view: { roomId: v.roomId, camera: { eye: [...c.eye] as [number, number, number], at: [...c.at] as [number, number, number], fov: c.fov }, roof: false, time: id === "evening" ? ("EVENING" as const) : ("DAY" as const) } }; })),
  { name: "home", after: STORY.length, tall: false, near: [], view: { roomId: null, camera: null, roof: false, time: "DAY" } },
];
