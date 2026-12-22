"use client";

import {
  applyDesignPatch, checkDesign, designLabels, designSummary, templateById,
  type DesignCheck, type DesignData, type DesignLabel, type DesignPatchOp, type DesignSummary, type VersionSource,
} from "@pi/domain/design";
import { readDesignBrief, readDesignRequest, requestNotes } from "@pi/domain/design-requests";
import { ApiError, createApiClient } from "@pi/web-auth/api";
import { CSRF_HEADERS } from "@pi/web-auth/session";
import { API_URL, SIGN_IN_ENABLED, usingApi } from "@/lib/config";
import { DEV_CUSTOMER } from "@/lib/session";

/** The design API's answers (backend/contracts/openapi, tag Design). */
export type DesignListItem = { id: string; title: string; latestVersion: number; updatedAt: string };
export type VersionItem = { version: number; source: VersionSource; summary: string; request: string | null; createdAt: string };
export type DesignView = {
  design: { id: string; title: string; latestVersion: number; updatedAt: string };
  version: VersionItem & { data: DesignData };
  check: DesignCheck;
  labels: DesignLabel[];
  summary: DesignSummary;
  /** Whether messages the fixed rules cannot read go to an AI model. */
  ai: boolean;
};
/** The answer to a message: what was said (questions, what was not done), and the new version if the design changed. */
export type DesignAnswer = { by: "rules" | "ai"; notes: string; view: DesignView | null };
type Change = { request?: string | null; summary: string; patch?: DesignPatchOp[]; data?: DesignData };

export interface Designs {
  list(): Promise<{ ai: boolean; designs: DesignListItem[] }>;
  start(brief: string): Promise<DesignAnswer>;
  send(id: string, input: { baseVersion: number; message: string; selectedId: string | null }): Promise<DesignAnswer>;
  get(id: string): Promise<DesignView>;
  versions(id: string): Promise<VersionItem[]>;
  version(id: string, n: number): Promise<DesignView>;
  save(id: string, input: Change & { baseVersion: number }): Promise<DesignView>;
  rename(id: string, title: string): Promise<void>;
  remove(id: string): Promise<void>;
}

const api = createApiClient({
  baseUrl: API_URL === null ? null : SIGN_IN_ENABLED ? "/bff/api" : API_URL,
  authHeaders: async (): Promise<Record<string, string>> =>
    SIGN_IN_ENABLED ? CSRF_HEADERS : { "x-actor-role": "customer", "x-actor-id": DEV_CUSTOMER.id, "x-actor-name": DEV_CUSTOMER.name },
});
const at = (id: string) => `/v1/designs/${encodeURIComponent(id)}`;

const remote: Designs = {
  list: async () => (await api<{ ai: boolean; designs: DesignListItem[] }>("/v1/designs")).data,
  start: async (brief) => (await api<DesignAnswer>("/v1/design-briefs", { method: "POST", body: { brief } })).data,
  send: async (id, body) => (await api<DesignAnswer>(`${at(id)}/messages`, { method: "POST", body })).data,
  get: async (id) => (await api<DesignView>(at(id))).data,
  versions: async (id) => (await api<{ versions: VersionItem[] }>(`${at(id)}/versions`)).data.versions,
  version: async (id, n) => (await api<DesignView>(`${at(id)}/versions/${n}`)).data,
  save: async (id, body) => (await api<DesignView>(`${at(id)}/versions`, { method: "POST", body })).data,
  rename: async (id, title) => void (await api(at(id), { method: "PATCH", body: { title } })),
  remove: async (id) => void (await api(at(id), { method: "DELETE" })),
};

/* ---------- Sample mode: the same rules, kept in this tab's memory ---------- */

type Kept = { title: string; updatedAt: string; versions: (VersionItem & { data: DesignData })[] };
const kept = new Map<string, Kept>();
export const SAMPLE_ID = "DES-SAMPLE";

function sampleView(id: string, n?: number): DesignView {
  const k = kept.get(id);
  const v = k?.versions[(n ?? k.versions.length) - 1];
  if (!k || !v) throw new ApiError(404, "This design was not found.", []);
  const base = k.versions[v.version - 2]?.data ?? null;
  return structuredClone({
    design: { id, title: k.title, latestVersion: k.versions.length, updatedAt: k.updatedAt },
    version: v, check: checkDesign(v.data, { base }), labels: designLabels(v.data), summary: designSummary(v.data), ai: false,
  });
}
function keepVersion(id: string, base: DesignData, c: Change) {
  const k = kept.get(id)!;
  const next = c.patch ? applyDesignPatch(base, c.patch) : { data: c.data!, problems: [] };
  const problems = [...next.problems, ...checkDesign(next.data, { base }).errors];
  if (problems.length) throw new ApiError(422, problems.map((p) => p.message).join(" "), []);
  k.updatedAt = new Date().toISOString();
  k.versions.push({ version: k.versions.length + 1, source: c.request ? "PROMPT" : "MANUAL", summary: c.summary, request: c.request ?? null, createdAt: k.updatedAt, data: structuredClone(next.data) });
}
const sample: Designs = {
  list: async () => ({ ai: false, designs: [...kept].map(([id, k]) => ({ id, title: k.title, latestVersion: k.versions.length, updatedAt: k.updatedAt })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) }),
  start: async (brief) => {
    const id = `DES-${crypto.randomUUID()}`, read = readDesignBrief(brief, (t) => templateById(t)!.data), t = templateById(read.templateId)!;
    kept.set(id, { title: read.title, updatedAt: "", versions: [] });
    keepVersion(id, t.data, { request: brief, patch: read.result.ops, summary: `Started from “${t.name}”. ${read.result.done.join(" ")}`.trim() });
    return { by: "rules", notes: [read.templateNote, requestNotes(read.result)].filter(Boolean).join("\n"), view: sampleView(id) };
  },
  send: async (id, { message, selectedId }) => {
    const data = sampleView(id).version.data, r = readDesignRequest(data, message, { selectedId }), notes = requestNotes(r);
    if (!r.ops.length) return { by: "rules", notes: notes || "There is nothing to change.", view: null };
    keepVersion(id, data, { request: message, patch: r.ops, summary: r.done.join(" ") });
    return { by: "rules", notes, view: sampleView(id) };
  },
  get: async (id) => sampleView(id),
  versions: async (id) => sampleView(id) && kept.get(id)!.versions.map(({ data: _data, ...v }) => v).reverse(),
  version: async (id, n) => sampleView(id, n),
  save: async (id, input) => {
    keepVersion(id, sampleView(id).version.data, input);
    return sampleView(id);
  },
  rename: async (id, title) => void (kept.get(id)!.title = title),
  remove: async (id) => void kept.delete(id),
};
if (!usingApi) {
  // One design to look at. Its two versions are made by the same rules as everything else.
  kept.set(SAMPLE_ID, { title: "Calm 2BHK in light oak", updatedAt: "", versions: [] });
  const start = templateById("2bhk")!.data;
  keepVersion(SAMPLE_ID, start, { request: "A calm, modern 2BHK in light oak. Keep our dining table.", summary: "Started from “2BHK”. Style set to Calm light oak. Marked dining table as yours, so it stays.", patch: [{ op: "setStyle", style: { name: "Calm light oak", notes: "Light oak floor and joinery, soft grey fabric, warm lights." } }, { op: "updateItem", id: "dining", set: { status: "EXISTING" } }] });
  keepVersion(SAMPLE_ID, kept.get(SAMPLE_ID)!.versions[0]!.data, { request: "Make the sofa bigger", summary: "Sofa in Living and dining is now 2,400 mm wide (was 2,200 mm).", patch: [{ op: "updateItem", id: "sofa", set: { width: 2400, x: 700 } }] });
}

export const designs: Designs = usingApi ? remote : sample;

export function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : "Something went wrong. Check your connection and try again.";
}
export const errorStatus = (e: unknown): number => (e instanceof ApiError ? e.status : 0);

/** Shown wherever a message can be sent, while AI is on (DPDP: say what goes where before it goes). */
export const AI_NOTICE = "Your message and the plan are sent to our AI provider, without your name or account. Leave out addresses and phone numbers.";

/** What the assistant adds to the first reply (parts of the brief it could not use), shown once after opening. */
const firstNotes = new Map<string, string>();
export const leaveNote = (id: string, note: string) => void firstNotes.set(id, note);
export const takeNote = (id: string): string | null => firstNotes.get(id) ?? null;
