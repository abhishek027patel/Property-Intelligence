# Image worker

Makes the photo-quality images of the Design Studio (`docs/product/studio-3d-plan.md`, phase 5).

1. It asks the API for work: `POST /v1/render-jobs/claim`. Nothing can call the worker, so it can stand on any machine, such as a rented one with a graphics card.
2. `src/scene-file.ts` builds the scene with the code the 3D view uses (`@pi/design-3d/scene` and `/patterns`), so furniture, finishes, lights and the sun are the same.
3. `scene.py` has Blender (Cycles) draw it and writes “Conceptual image” on it. It sets the brightness from a small test picture first.
4. The image goes to the API. The plan is handed to Blender directly and never written to disk.

The worker never learns whose home it is: the API sends sizes, kinds and looks, without the customer, the design's name or any name that was typed.

## Run it

```sh
openssl rand -hex 32                     # RENDER_WORKER_TOKEN: the same on the API and the worker, in the secret store
docker build -f workers/render/Dockerfile -t pi-render-worker .
docker run --rm --gpus all -e RENDER_API_URL=https://api.example.com -e RENDER_WORKER_TOKEN pi-render-worker
```

Leave out `--gpus all` without a graphics card. Several workers can run at once; each image goes to one of them.

| Variable | Usual | |
|---|---|---|
| `RENDER_API_URL` | needed | `https`, because the token travels with it. `RENDER_ALLOW_HTTP=true` only inside a private network |
| `RENDER_WORKER_TOKEN` | needed | At least 32 characters |
| `RENDER_PROGRAM` | `blender` | The Blender program, or a `python3` that has `requirements.txt` |
| `RENDER_SAMPLES` | 96 | Higher is cleaner and slower |
| `RENDER_TIMEOUT_MINUTES` | 35 | At most 40; the API gives a job to another worker after 45 |
| `RENDER_PAUSE_SECONDS` | 5 | Between questions when there is no work |
| `RENDER_DEVICE` | a graphics card if there is one | `cpu` to leave it alone |

On the API: `RENDER_WORKER_TOKEN` turns images on, `DESIGN_RENDER_DAILY_LIMIT` (5) is per customer per day.

## Look at a picture without the API

```sh
RENDER_PROGRAM=python3 pnpm --filter @pi/render-worker sample /tmp/out LIVING EVENING 48 "warm walnut style; add downlights in the living room"
```

When a change makes the pictures look different, raise `RENDER_LOOK` in `packages/domain/src/design-renders.ts`: old images are then not taken for new ones.

## Licence

Blender is GPL. `scene.py` uses its Python interface, so that one file is GPL-2.0-or-later. It runs as its own program and shares no code with the rest of the platform.
