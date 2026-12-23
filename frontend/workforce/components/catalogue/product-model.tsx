"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import View3D, { type SceneProduct } from "@pi/design-3d/view";
import { shownModel } from "@pi/domain/catalog";
import type { DesignData } from "@pi/domain/design";
import type { TimeOfDay } from "@pi/domain/design-lights";
import { formatDate } from "@pi/domain/format";
import { checkGlb, MODEL_LIMITS, modelProblems, type ModelQuality, type Turn } from "@pi/domain/glb";
import { api, ApiError } from "@/lib/api/client";
import { prepareModel, unitScale } from "@/lib/prepare-model";
import type { ProductRow } from "./catalogue-list";

type Ready = { name: string; source: Uint8Array; turn: Turn; files: Record<ModelQuality, Uint8Array>; triangles: number; materials: string[]; size: string; problems: string[] };
const kb = (n: number) => `${Math.ceil(n / 1000).toLocaleString("en-IN")} KB`;
const why = (e: unknown) => (e instanceof ApiError ? [e.message, ...e.problems].filter((v, i, a) => a.indexOf(v) === i).join(" ") : e instanceof Error ? e.message : "Something went wrong.");

/** The product's 3D model: choose a file, see it the way customers will, then save it. The server checks it again. */
export default function ProductModelPanel({ row, unsaved, canEdit, onSaved }: { row: ProductRow; unsaved: boolean; canEdit: boolean; onSaved: (p: ProductRow, text: string) => void }) {
  const [ready, setReady] = useState<Ready | null>(null), [part, setPart] = useState(row.model?.colourPart ?? ""), [colour, setColour] = useState(row.variants[0]?.id ?? "");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null), [looking, setLooking] = useState(false), [time, setTime] = useState<TimeOfDay>("DAY");
  const path = `/v1/admin/design-products/${row.id}`, materials = ready?.materials ?? row.model?.materials ?? [], several = row.variants.length > 1;

  async function run(f: () => Promise<void>) {
    setBusy(true); setProblem(null);
    try { await f(); } catch (e) { setProblem(why(e)); } finally { setBusy(false); }
  }
  const prepare = (name: string, source: Uint8Array, turn: Turn) => run(async () => {
    const raw = checkGlb(source);
    if (!raw.facts || raw.problems.length) throw new Error(raw.problems.join(" "));
    const files = await prepareModel(source, { turn, scale: unitScale(raw.facts, row, turn) }), full = checkGlb(files.full), f = full.facts;
    if (!f) throw new Error(full.problems.join(" "));
    setReady({ name, source, turn, files, triangles: f.triangles, materials: f.materials, size: `${f.width} × ${f.depth} × ${f.height} mm`, problems: [...new Set([...modelProblems(checkGlb(files.phone), row, "phone"), ...modelProblems(full, row, "full")])] });
    setPart((p) => (f.materials.includes(p) ? p : ""));
    setLooking(true);
  });
  const choose = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MODEL_LIMITS.sourceBytes) return setProblem("The file is over 40 MB. Make its pictures smaller first.");
    void run(async () => { await prepare(file.name.slice(0, 160), new Uint8Array(await file.arrayBuffer()), 0); });
  };
  const save = () => run(async () => {
    const send = async (quality: ModelQuality) => {
      const bytes = ready!.files[quality] as Uint8Array<ArrayBuffer>, { data } = await api<{ file: string; uploadUrl: string }>(`${path}/model-files`, { method: "POST", body: { quality, sizeBytes: bytes.byteLength } });
      const put = await fetch(data.uploadUrl, { method: "PUT", headers: { "content-type": "model/gltf-binary" }, body: bytes }).catch(() => null);
      if (!put?.ok) throw new Error("The file could not be uploaded. Try again.");
      return data.file;
    };
    const phone = await send("phone"), full = await send("full");
    const { data } = await api<ProductRow>(`${path}/model`, { method: "PUT", body: { phone, full, colourPart: several && part ? part : null, sourceName: ready!.name }, headers: { "if-match": `"${row.version}"` } });
    onSaved(data, data.status !== row.status ? "3D model saved. The product must be checked again before customers see it." : "3D model saved.");
  });
  const remove = () => run(async () => onSaved((await api<ProductRow>(`${path}/model`, { method: "DELETE", headers: { "if-match": `"${row.version}"` } })).data, "3D model removed."));

  /* The same view customers get, on a bare floor: the product with its front towards the bottom of the plan. */
  const data = useMemo<DesignData>(() => {
    const room = 1500 + Math.max(row.width, row.depth);
    return { rooms: [{ id: "room", name: "In a room", type: "LIVING", x: 0, y: 0, width: room, depth: room, ceilingHeight: 2900, measurement: "MANUAL" }], openings: [], style: null, items: [{ id: "item", roomId: "room", type: row.type, name: row.name, x: (room - row.width) / 2, y: (room - row.depth) / 2, width: row.width, depth: row.depth, height: row.height, rotation: 0, status: "PROPOSED", finish: null, product: { id: row.id, variantId: colour } }] };
  }, [row, colour]);
  const products = useMemo<SceneProduct[]>(() => {
    const model = ready ? { version: `${ready.name}-${ready.turn}`, phoneBytes: 0, fullBytes: 0, colourPart: part || null } : shownModel(row.model);
    return [{ id: row.id, variants: row.variants, width: row.width, depth: row.depth, height: row.height, model: model && { ...model, colourPart: part || null } }];
  }, [ready, row, part]);
  const load = useCallback(async () => (ready ? ready.files.phone : new Uint8Array(await (await api<Blob>(`${path}/model/phone`, { as: "blob" })).data.arrayBuffer())), [ready, path]);
  useEffect(() => { if (row.model) setLooking(true); }, [row.model]);

  return (
    <section className="ops-panel">
      <h2>3D model (optional)</h2>
      {row.model ? (
        <p className="ops-muted">{row.model.sourceName}, {row.model.width} × {row.model.depth} × {row.model.height} mm, {row.model.triangles.toLocaleString("en-IN")} triangles. Phone file {kb(row.model.phone.bytes)}, computer file {kb(row.model.full.bytes)}. Added by {row.model.addedBy}, {formatDate(row.model.addedAt)}.</p>
      ) : (
        <p className="ops-muted">Without one, the Studio draws a plain shape of the right size. Use one GLB file, uncompressed, from the source you name below.</p>
      )}
      {problem && <p className="ops-message ops-message--bad" role="alert">{problem}</p>}
      {canEdit && unsaved && <p className="ops-muted">Save your changes to the entry before you add a model.</p>}
      {canEdit && <label className="ops-field"><span>{row.model ? "Replace the file (.glb)" : "File (.glb)"}</span><input className="ops-input" type="file" accept=".glb,model/gltf-binary" disabled={busy || unsaved} onChange={(e) => choose(e.target.files?.[0])} /></label>}
      {busy && <p className="ops-muted" role="status">Working…</p>}
      {ready && <p role="status">{ready.name}: {ready.size}, {ready.triangles.toLocaleString("en-IN")} triangles. Phone file {kb(ready.files.phone.byteLength)}, computer file {kb(ready.files.full.byteLength)}.</p>}
      {ready && ready.problems.length > 0 && <ul className="ops-problems">{ready.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {(ready || (row.model && canEdit)) && several && (
        <label className="ops-field"><span>Part that takes the other colours ({row.variants[0]?.name} is the model as it is)</span>
          <select className="ops-input" value={part} disabled={!ready} onChange={(e) => setPart(e.target.value)}><option value="">Choose a part</option>{materials.map((m, n) => <option key={`${m}${n}`} value={m}>{m}</option>)}</select>
        </label>
      )}
      {looking && (ready || row.model) && (
        <>
          <p className="ops-muted">Its front must face the bottom of the picture, towards you.{ready ? " Turn it if it does not." : ""}</p>
          <div className="ops-actions">
            {ready && <button type="button" className="ops-button ops-button--ghost ops-button--small" disabled={busy} onClick={() => void prepare(ready.name, ready.source, ((ready.turn + 90) % 360) as Turn)}>Turn a quarter</button>}
            {several && row.variants.map((v) => <button key={v.id} type="button" className="ops-button ops-button--ghost ops-button--small" aria-pressed={v.id === colour} onClick={() => setColour(v.id)}>{v.name}</button>)}
          </div>
          <View3D key={ready ? `${ready.name}-${ready.turn}` : "saved"} data={data} products={products} load={load} selectedId={null} onSelect={() => undefined} readOnly time={time} onTime={setTime} fallback="This device cannot show 3D." />
        </>
      )}
      <div className="ops-actions">
        {ready && <button type="button" className="ops-button" disabled={busy || ready.problems.length > 0 || (several && !part)} onClick={() => void save()}>Save the 3D model</button>}
        {ready && <button type="button" className="ops-button ops-button--ghost" disabled={busy} onClick={() => setReady(null)}>Cancel</button>}
        {!ready && row.model && canEdit && <button type="button" className="ops-button ops-button--ghost" disabled={busy || unsaved} onClick={() => void remove()}>Remove the 3D model</button>}
      </div>
    </section>
  );
}
