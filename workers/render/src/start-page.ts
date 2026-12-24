/** Makes the pictures of the Studio's start page from its own messages: pnpm --filter @pi/render-worker start-page <folder> [samples] [names]. */
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { applyDesignPatch, templateById } from "@pi/domain/design";
import { readDesignBrief, readDesignRequest } from "@pi/domain/design-requests";
import { STORY, STORY_PICTURES, STORY_PLAN } from "@pi/domain/design-story";
import { draw } from "./blender.ts";
import { sceneFile } from "./scene-file.ts";

const [folder, samples = "64", names] = process.argv.slice(2);
if (!folder) throw new Error("Name a folder for the pictures.");
await mkdir(folder, { recursive: true });
let data = applyDesignPatch(templateById(STORY_PLAN)!.data, readDesignBrief(STORY[0]!.message, (id) => templateById(id)!.data).result.ops).data;
const states = [data, data];
for (const s of STORY.slice(2)) states.push((data = applyDesignPatch(data, readDesignRequest(data, s.message).ops).data));
for (const p of STORY_PICTURES.filter((x) => !names || names.split(",").includes(x.name))) {
  const file = sceneFile({ data: states[p.after - 1]!, products: [], view: p.view }, { samples: Number(samples), near: [...p.near], ...(process.env.SMALL ? (p.tall ? { width: 400, height: 600 } : { width: 800, height: 450 }) : p.tall ? { width: 800, height: 1200 } : {}) });
  // The page says "Conceptual image" beside each picture, where it is never cut off.
  file.json.label = "";
  await writeFile(join(folder, `${p.name}.jpg`), await draw(join(folder, "work"), file, {}, { program: process.env.RENDER_PROGRAM ?? "blender", timeoutMs: 3_600_000, quiet: true }));
  // The part of the room behind the pieces in front, and the outline of those pieces: layers.py joins them.
  if (p.near.length) for (const [from, to] of [["back.png", "-back.png"], ["near.png", "-near.png"]] as const) await copyFile(join(folder, "work", from), join(folder, p.name + to));
  console.log(p.name);
}
