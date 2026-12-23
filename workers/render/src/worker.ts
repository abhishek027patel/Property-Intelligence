/**
 * Asks the API for one image at a time and has Blender make it (README.md). It needs only a way out to the API: no
 * database, no storage keys, nothing listening. A job it cannot finish goes back, and a job it never hands back is
 * given to another worker when its time is up.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { draw } from "./blender.ts";
import { sceneFile, type RenderJob } from "./scene-file.ts";

export type Settings = { api: string; token: string; program: string; samples: number; timeoutMs: number; pauseMs: number };
export function settings(env: NodeJS.ProcessEnv): Settings {
  const api = env.RENDER_API_URL?.replace(/\/+$/, "") ?? "", token = env.RENDER_WORKER_TOKEN ?? "";
  if (!/^https?:\/\//.test(api)) throw new Error("RENDER_API_URL is needed, such as https://api.example.com");
  // The token would travel in the open. Inside one machine or cluster it does not leave.
  if (api.startsWith("http://") && env.RENDER_ALLOW_HTTP !== "true" && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(api)) throw new Error("RENDER_API_URL must be https (RENDER_ALLOW_HTTP=true inside a private network)");
  if (token.length < 32) throw new Error("RENDER_WORKER_TOKEN is needed: the same one the API has");
  const whole = (name: string, usual: number) => { const n = Number(env[name] ?? usual); if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a whole number above 0`); return n; };
  // Under the API's 45 minutes for one job.
  return { api, token, program: env.RENDER_PROGRAM ?? "blender", samples: whole("RENDER_SAMPLES", 96), timeoutMs: Math.min(40, whole("RENDER_TIMEOUT_MINUTES", 35)) * 60_000, pauseMs: whole("RENDER_PAUSE_SECONDS", 5) * 1000 };
}
const say = (msg: string, more: object = {}) => console.log(JSON.stringify({ level: "info", msg, ...more }));

/** Does one job if there is one. Returns whether there was. */
export async function work(s: Settings, make: typeof draw = draw): Promise<boolean> {
  const call = (path: string, init: RequestInit = {}) => fetch(`${s.api}/v1/render-jobs/${path}`, { ...init, headers: { authorization: `Bearer ${s.token}`, ...init.headers }, signal: AbortSignal.timeout(60_000), redirect: "error" });
  const claimed = await call("claim", { method: "POST" });
  if (claimed.status === 204) return false;
  if (!claimed.ok) throw new Error(`The API answered ${claimed.status}`);
  const job = (await claimed.json()) as RenderJob, at = encodeURIComponent(job.id), lease = `lease=${encodeURIComponent(job.lease)}`, started = Date.now();
  const folder = await mkdtemp(join(tmpdir(), "render-"));
  try {
    const file = sceneFile(job, { samples: s.samples }), models: Record<string, Uint8Array> = {};
    for (const id of file.models) {
      if (!/^PRD-[0-9A-F]{8}$/.test(id)) continue;
      // Without its file the product is drawn as a plain shape, as the 3D view does.
      const res = await call(`${at}/models/${id}?${lease}`);
      if (res.ok) models[id] = new Uint8Array(await res.arrayBuffer());
    }
    const image = await make(folder, file, models, { program: s.program, timeoutMs: s.timeoutMs, quiet: true });
    const sent = await call(`${at}/image?${lease}`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: new Uint8Array(image) });
    // 409: the customer deleted it meanwhile, or it took too long and another worker has it.
    if (!sent.ok && sent.status !== 409) throw new Error(`The API refused the image (${sent.status})`);
    say(sent.ok ? "image made" : "image no longer wanted", { render: job.id, seconds: Math.round((Date.now() - started) / 1000) });
  } catch (e) {
    console.error(JSON.stringify({ level: "error", msg: "image failed", render: job.id, reason: e instanceof Error ? e.message : "unknown" }));
    await call(`${at}/failed?${lease}`, { method: "POST" }).catch(() => undefined);
  } finally {
    // The plan of someone's home does not stay on this machine.
    await rm(folder, { recursive: true, force: true });
  }
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = settings(process.env);
  let on = true, troubles = 0;
  for (const name of ["SIGINT", "SIGTERM"] as const) process.on(name, () => { if (!on) process.exit(1); on = false; say("stopping after this image"); });
  say("waiting for work", { samples: s.samples });
  while (on) {
    let had = false;
    try { had = await work(s); troubles = 0; } catch (e) { troubles++; console.error(JSON.stringify({ level: "error", msg: "the API could not be reached", reason: e instanceof Error ? e.message : "unknown" })); }
    if (!had && on) await new Promise((r) => setTimeout(r, Math.min(120_000, s.pauseMs * 2 ** Math.min(5, troubles))));
  }
}
