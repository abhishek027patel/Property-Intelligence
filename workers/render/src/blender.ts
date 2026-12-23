import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SceneFile } from "./scene-file.ts";

const SCRIPT = fileURLToPath(new URL("../scene.py", import.meta.url));

/**
 * Has Blender draw a scene and returns the picture. The scene goes to it directly, as one line of JSON and then the bytes
 * it lists: the plan of someone's home is not written to this machine's disk. Blender keeps the picture, and the
 * products' own 3D files, in `folder`, which the caller deletes.
 */
export async function draw(folder: string, file: SceneFile, models: Record<string, Uint8Array>, o: { /** "blender", or a python that has the bpy package. */ program: string; timeoutMs: number; quiet?: boolean }): Promise<Uint8Array> {
  await mkdir(folder, { recursive: true });
  const pictures = Object.entries(file.pictures), files = Object.entries(models);
  const head = { ...file.json, pictures: pictures.map(([name, p]) => ({ name, size: p.size, bytes: p.dots.length })), models: files.map(([id, bytes]) => ({ id, bytes: bytes.length })) };
  const input = Buffer.concat([Buffer.from(`${JSON.stringify(head)}\n`), ...pictures.map(([, p]) => p.dots), ...files.map(([, bytes]) => bytes)]);
  const args = /blender(\.exe)?$/i.test(o.program) ? ["-b", "--factory-startup", "--python-exit-code", "1", "--python", SCRIPT, "--", folder] : [SCRIPT, folder];
  await new Promise<void>((resolve, reject) => {
    // Only what Blender needs: it never sees the worker's token.
    const { PATH, HOME, RENDER_DEVICE, LD_LIBRARY_PATH, NVIDIA_VISIBLE_DEVICES } = process.env;
    const child = spawn(o.program, args, { stdio: ["pipe", o.quiet ? "ignore" : "inherit", "inherit"], env: { PATH, HOME, ...(RENDER_DEVICE ? { RENDER_DEVICE } : {}), ...(LD_LIBRARY_PATH ? { LD_LIBRARY_PATH } : {}), ...(NVIDIA_VISIBLE_DEVICES ? { NVIDIA_VISIBLE_DEVICES } : {}) } as NodeJS.ProcessEnv });
    const timer = setTimeout(() => child.kill("SIGKILL"), o.timeoutMs);
    // Blender may stop before it has read everything; its exit says why.
    child.stdin!.on("error", () => undefined).end(input);
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code, signal) => { clearTimeout(timer); if (code === 0) resolve(); else reject(new Error(signal ? "Blender took too long" : `Blender stopped with code ${code}`)); });
  });
  return readFile(join(folder, "out.jpg"));
}
