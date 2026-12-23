import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SceneFile } from "./scene-file.ts";

const SCRIPT = fileURLToPath(new URL("../scene.py", import.meta.url));

/** Writes the scene into the folder, has Blender draw it and returns the picture. Nothing of the job is passed on the command line. */
export async function draw(folder: string, file: SceneFile, models: Record<string, Uint8Array>, o: { /** "blender", or a python that has the bpy package. */ program: string; timeoutMs: number; quiet?: boolean }): Promise<Uint8Array> {
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "scene.json"), JSON.stringify(file.json));
  for (const [name, bytes] of Object.entries(file.pictures)) await writeFile(join(folder, name), bytes);
  for (const [id, bytes] of Object.entries(models)) await writeFile(join(folder, `${id}.glb`), bytes);
  const args = /blender(\.exe)?$/i.test(o.program) ? ["-b", "--factory-startup", "--python-exit-code", "1", "--python", SCRIPT, "--", folder] : [SCRIPT, folder];
  await new Promise<void>((resolve, reject) => {
    // Only what Blender needs: it never sees the worker's token.
    const { PATH, HOME, RENDER_DEVICE, LD_LIBRARY_PATH, NVIDIA_VISIBLE_DEVICES } = process.env;
    const child = spawn(o.program, args, { stdio: ["ignore", o.quiet ? "ignore" : "inherit", "inherit"], env: { PATH, HOME, ...(RENDER_DEVICE ? { RENDER_DEVICE } : {}), ...(LD_LIBRARY_PATH ? { LD_LIBRARY_PATH } : {}), ...(NVIDIA_VISIBLE_DEVICES ? { NVIDIA_VISIBLE_DEVICES } : {}) } as NodeJS.ProcessEnv });
    const timer = setTimeout(() => child.kill("SIGKILL"), o.timeoutMs);
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code, signal) => { clearTimeout(timer); if (code === 0) resolve(); else reject(new Error(signal ? "Blender took too long" : `Blender stopped with code ${code}`)); });
  });
  return readFile(join(folder, "out.jpg"));
}
