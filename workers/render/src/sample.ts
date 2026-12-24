/** Draws one view of a starting plan into a folder, without the API: pnpm --filter @pi/render-worker sample <folder> [room id | room type | home | roof] [DAY|EVENING|NIGHT] [samples]. */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOM_TYPES, templateById } from "@pi/domain/design";
import { TIMES } from "@pi/domain/design-lights";
import { readDesignRequest } from "@pi/domain/design-requests";
import { applyDesignPatch } from "@pi/domain/design";
import { draw } from "./blender.ts";
import { sceneFile } from "./scene-file.ts";

const [folder, where = "LIVING", when = "DAY", samples = "64", ...message] = process.argv.slice(2);
if (!folder) throw new Error("Name a folder for the result.");
let data = templateById("2bhk")!.data;
for (const m of (message.join(" ") || "warm walnut style; herringbone oak floor in the living room; add downlights in the living room").split(";")) data = applyDesignPatch(data, readDesignRequest(data, m.trim()).ops).data;
const type = ROOM_TYPES.find((t) => t === where.toUpperCase()), id = data.rooms.find((r) => r.id === where)?.id, time = TIMES.find((t) => t === when.toUpperCase()) ?? "DAY";
const file = sceneFile({ data, products: [], view: { roomId: id ?? data.rooms.find((r) => r.type === type)?.id ?? null, camera: null, roof: where === "roof", time } }, { samples: Number(samples), ...(process.env.SMALL ? { width: 800, height: 450 } : {}) });
const started = Date.now();
await writeFile(join(folder, "image.jpg"), await draw(join(folder, "work"), file, {}, { program: process.env.RENDER_PROGRAM ?? "blender", timeoutMs: 3_600_000 }));
console.log(`${Math.round((Date.now() - started) / 1000)} s`);
