import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { inflateSync } from "node:zlib";
import { templateById } from "@pi/domain/design";
import { png } from "../src/png.ts";
import { sceneFile, type RenderJob } from "../src/scene-file.ts";
import { settings, work, type Settings } from "../src/worker.ts";

const data = templateById("2bhk")!.data, living = data.rooms.find((r) => r.type === "LIVING")!.id;
type Shell = { hidden: boolean }[];
const file = (view: Partial<RenderJob["view"]>) => sceneFile({ data, products: [], view: { roomId: null, camera: null, roof: false, time: "DAY", ...view } }, { samples: 8 });

test("a PNG holds the dots it was given", () => {
  const p = Buffer.from(png(2, 2, 1, Uint8Array.from([1, 2, 3, 4])));
  assert.equal(p.subarray(1, 4).toString(), "PNG");
  const at = p.indexOf("IDAT");
  assert.deepEqual([...inflateSync(p.subarray(at + 4, at + 4 + p.readUInt32BE(at - 4)))], [0, 1, 2, 0, 3, 4]);
});

test("the scene: closed inside a room, open from above with the walls in the way left out", () => {
  const inside = file({ roomId: living }), above = file({}), out = file({ roof: true });
  assert.equal((inside.json.shell as Shell).some((b) => b.hidden), false);
  assert.ok((above.json.shell as Shell).some((b) => b.hidden));
  assert.ok((above.json.sheets as unknown[]).length < (inside.json.sheets as unknown[]).length, "no ceilings from above");
  assert.equal(out.json.covered, true);
  assert.equal((inside.json.items as unknown[]).length, data.items.length);
  assert.match(String(inside.json.label), /^Conceptual image/);
  for (const name of ["wood.png", "fabric.png"]) assert.ok(inside.pictures[name]);
  const cam = { eye: [1, 1.5, 1], at: [2, 1.5, 2], fov: 50 } as RenderJob["view"]["camera"];
  assert.deepEqual(file({ roomId: living, camera: cam }).json.camera, cam);
});

test("settings: a token that would travel in the open is refused", () => {
  const token = "t".repeat(32);
  assert.throws(() => settings({ RENDER_API_URL: "http://api.example.com", RENDER_WORKER_TOKEN: token }), /https/);
  assert.throws(() => settings({ RENDER_API_URL: "https://api.example.com", RENDER_WORKER_TOKEN: "short" }), /TOKEN/);
  assert.equal(settings({ RENDER_API_URL: "https://api.example.com/", RENDER_WORKER_TOKEN: token }).api, "https://api.example.com");
  assert.equal(settings({ RENDER_API_URL: "http://localhost:8080", RENDER_WORKER_TOKEN: token }).samples, 96);
});

test("one job: made and handed back, or given back; the plan does not stay on this machine", async () => {
  const seen: string[] = [];
  let jobs = 2;
  const api = createServer((req, res) => {
    seen.push(`${req.method} ${req.url} ${req.headers.authorization}`);
    if (!req.url!.endsWith("/claim")) return void req.resume().on("end", () => res.writeHead(204).end());
    if (!jobs--) return void res.writeHead(204).end();
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "RND-1", lease: "L", data, view: { roomId: null, camera: null, roof: false, time: "DAY" }, products: [] }));
  }).listen(0, "127.0.0.1");
  await new Promise((r) => api.once("listening", r));
  const s: Settings = { api: `http://127.0.0.1:${(api.address() as AddressInfo).port}`, token: "T", program: "none", samples: 1, timeoutMs: 1000, pauseMs: 1 }, folders: string[] = [];
  assert.equal(await work(s, async (folder) => { folders.push(folder); return Uint8Array.of(1); }), true);
  assert.equal(await work(s, async (folder) => { folders.push(folder); throw new Error("no"); }), true);
  assert.equal(await work(s), false);
  api.close();
  assert.deepEqual(seen, ["POST /v1/render-jobs/claim Bearer T", "PUT /v1/render-jobs/RND-1/image?lease=L Bearer T", "POST /v1/render-jobs/claim Bearer T", "POST /v1/render-jobs/RND-1/failed?lease=L Bearer T", "POST /v1/render-jobs/claim Bearer T"]);
  assert.ok(folders.length === 2 && folders.every((f) => !existsSync(f)));
});
