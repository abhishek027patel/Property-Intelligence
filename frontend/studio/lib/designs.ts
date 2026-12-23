"use client";

import {
  applyDesignPatch, checkDesign, designLabels, designSummary, templateById,
  type DesignCheck, type DesignData, type DesignLabel, type DesignPatchOp, type DesignSummary, type VersionSource,
} from "@pi/domain/design";
import { conditionNotes, designFromInspection, measuredRooms, notesForChange, openFindings, type ConditionNote } from "@pi/domain/design-report";
import type { PartsList } from "@pi/domain/design-parts";
import { sampleProperty, sampleReport as sampleHealthReport } from "@pi/domain/sample-report";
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
  /** The linked property's report: open findings and what they mean for this design. Null when none is linked. */
  report: DesignReport | null;
};
export type DesignReport = { propertyId: string; title: string; url: string | null; notes: ConditionNote[] };
/** A property with a delivered report that a design can start from. */
export type ReportOffer = { propertyId: string; title: string; location: string; measuredRooms: number; openFindings: number };
/** The answer to a message: what was said (questions, what was not done), and the new version if the design changed. */
export type DesignAnswer = { by: "rules" | "ai"; notes: string; view: DesignView | null };
type Change = { request?: string | null; summary: string; patch?: DesignPatchOp[]; data?: DesignData };

export interface Designs {
  list(): Promise<{ ai: boolean; designs: DesignListItem[] }>;
  reports(): Promise<ReportOffer[]>;
  /** propertyId only after the customer agreed to use that property's report. */
  start(brief: string, propertyId: string | null): Promise<DesignAnswer>;
  /** A design from rooms the customer drew themselves. */
  create(title: string, patch: DesignPatchOp[], summary: string): Promise<DesignView>;
  stopReport(id: string): Promise<void>;
  send(id: string, input: { baseVersion: number; message: string; selectedId: string | null }): Promise<DesignAnswer>;
  get(id: string): Promise<DesignView>;
  versions(id: string): Promise<VersionItem[]>;
  version(id: string, n: number): Promise<DesignView>;
  /** What a version needs and may cost; city: null uses the linked property's city, or rates for every city. */
  parts(id: string, n: number, city: string | null): Promise<PartsList>;
  save(id: string, input: Change & { baseVersion: number }): Promise<DesignView>;
  rename(id: string, title: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export const api = createApiClient({
  baseUrl: API_URL === null ? null : SIGN_IN_ENABLED ? "/bff/api" : API_URL,
  authHeaders: async (): Promise<Record<string, string>> =>
    SIGN_IN_ENABLED ? CSRF_HEADERS : { "x-actor-role": "customer", "x-actor-id": DEV_CUSTOMER.id, "x-actor-name": DEV_CUSTOMER.name },
});
const at = (id: string) => `/v1/designs/${encodeURIComponent(id)}`;

const remote: Designs = {
  list: async () => (await api<{ ai: boolean; designs: DesignListItem[] }>("/v1/designs")).data,
  reports: async () => (await api<{ properties: ReportOffer[] }>("/v1/design-properties")).data.properties,
  start: async (brief, propertyId) => (await api<DesignAnswer>("/v1/design-briefs", { method: "POST", body: { brief, propertyId, useReportData: propertyId !== null } })).data,
  create: async (title, patch, summary) => (await api<DesignView>("/v1/designs", { method: "POST", body: { title, template: "blank", patch, summary } })).data,
  stopReport: async (id) => void (await api(`${at(id)}/report`, { method: "DELETE" })),
  send: async (id, body) => (await api<DesignAnswer>(`${at(id)}/messages`, { method: "POST", body })).data,
  get: async (id) => (await api<DesignView>(at(id))).data,
  versions: async (id) => (await api<{ versions: VersionItem[] }>(`${at(id)}/versions`)).data.versions,
  version: async (id, n) => (await api<DesignView>(`${at(id)}/versions/${n}`)).data,
  parts: async (id, n, city) => (await api<PartsList>(`${at(id)}/versions/${n}/parts${city ? `?city=${encodeURIComponent(city)}` : ""}`)).data,
  save: async (id, body) => (await api<DesignView>(`${at(id)}/versions`, { method: "POST", body })).data,
  rename: async (id, title) => void (await api(at(id), { method: "PATCH", body: { title } })),
  remove: async (id) => void (await api(at(id), { method: "DELETE" })),
};

/* ---------- Sample mode: the same rules, kept in this tab's memory ---------- */

type Kept = { title: string; updatedAt: string; report?: boolean; versions: (VersionItem & { data: DesignData })[] };
const kept = new Map<string, Kept>();
export const SAMPLE_ID = "DES-SAMPLE";
export const SAMPLE_REPORT_ID = "DES-SAMPLE-REPORT";
/** SAMPLE room sizes for the sample property. */
const sampleRooms = ([["Living and dining", "6.4", "4.2"], ["Kitchen", "3.2", "2.7"], ["Primary bedroom", "4.3", "3.7"], ["Bedroom 2", "3.7", "3.4"], ["Bedroom 3", "3.4", "3.2"], ["Primary bathroom", "2.5", "1.7"], ["Bathroom", "2.3", "1.6"], ["Utility", "2.0", "1.5"]] as const)
  .map(([room, lengthM, widthM], i) => ({ id: `R-${i}`, room, lengthM, widthM, heightM: "2.9" }));
const sampleReport = (data: DesignData): DesignReport => ({ propertyId: sampleProperty.id, title: sampleProperty.title, url: null, notes: conditionNotes(data, sampleHealthReport.findings) });

function sampleView(id: string, n?: number): DesignView {
  const k = kept.get(id);
  const v = k?.versions[(n ?? k.versions.length) - 1];
  if (!k || !v) throw new ApiError(404, "This design was not found.", []);
  return structuredClone({
    design: { id, title: k.title, latestVersion: k.versions.length, updatedAt: k.updatedAt },
    version: v, check: checkDesign(v.data, { base: k.versions[0]!.data }), labels: designLabels(v.data), summary: designSummary(v.data), ai: false,
    report: k.report ? sampleReport(v.data) : null,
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
/** With the API the rules run there; only sample mode needs them here, and only once someone writes. */
const rules = () => import("@pi/domain/design-requests");
const sample: Designs = {
  list: async () => ({ ai: false, designs: [...kept].map(([id, k]) => ({ id, title: k.title, latestVersion: k.versions.length, updatedAt: k.updatedAt })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) }),
  reports: async () => [{ ...sampleProperty, propertyId: sampleProperty.id, measuredRooms: measuredRooms(sampleRooms).length, openFindings: openFindings(sampleHealthReport.findings).length }],
  create: async (title, patch, summary) => {
    const id = `DES-${crypto.randomUUID()}`;
    kept.set(id, { title, updatedAt: "", versions: [] });
    keepVersion(id, templateById("blank")!.data, { patch, summary });
    return sampleView(id);
  },
  stopReport: async (id) => void (kept.get(id)!.report = false),
  start: async (brief, propertyId) => {
    const { readDesignBrief, requestNotes } = await rules();
    const measured = propertyId ? designFromInspection(sampleRooms) : null;
    const id = `DES-${crypto.randomUUID()}`, read = readDesignBrief(brief, (t) => templateById(t)!.data, measured), t = templateById(read.templateId)!;
    kept.set(id, { title: read.title, updatedAt: "", versions: [], report: measured !== null });
    keepVersion(id, measured ?? t.data, { request: brief, patch: read.result.ops, summary: `${measured ? "Started from the room sizes your inspector measured." : `Started from “${t.name}”.`} ${read.result.done.join(" ")}`.trim() });
    return { by: "rules", notes: [read.templateNote, requestNotes(read.result)].filter(Boolean).join("\n"), view: sampleView(id) };
  },
  send: async (id, { message, selectedId }) => {
    const { readDesignRequest, requestNotes } = await rules();
    const data = sampleView(id).version.data, r = readDesignRequest(data, message, { selectedId }), notes = requestNotes(r);
    if (!r.ops.length) return { by: "rules", notes: notes || "There is nothing to change.", view: null };
    keepVersion(id, data, { request: message, patch: r.ops, summary: r.done.join(" ") });
    const view = sampleView(id);
    return { by: "rules", notes: [notes, view.report ? notesForChange(view.report.notes, data) : ""].filter(Boolean).join("\n"), view };
  },
  get: async (id) => sampleView(id),
  versions: async (id) => sampleView(id) && kept.get(id)!.versions.map(({ data: _data, ...v }) => v).reverse(),
  version: async (id, n) => sampleView(id, n),
  // No prices in sample mode: the cost library lives with the API, and we do not make figures up.
  parts: async (id, n, city) => (await import("@pi/domain/design-parts")).pricedParts(sampleView(id, n).version.data, [], city),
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

if (!usingApi) {
  // The sample property's report in a design, for the same reason.
  const measured = designFromInspection(sampleRooms)!;
  kept.set(SAMPLE_REPORT_ID, { title: "3BHK from its report", updatedAt: "", versions: [], report: true });
  keepVersion(SAMPLE_REPORT_ID, measured, { request: "Calm light oak for the whole home.", summary: "Started from the room sizes your inspector measured. Style set to Calm light oak.", patch: [{ op: "setStyle", style: { name: "Calm light oak", notes: "Light oak floor and joinery, soft grey fabric, warm lights." } }] });
}

export const designs: Designs = usingApi ? remote : sample;

export function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : "Something went wrong. Check your connection and try again.";
}
export const errorStatus = (e: unknown): number => (e instanceof ApiError ? e.status : 0);

/** Shown wherever a message can be sent, while AI is on (DPDP: say what goes where before it goes). */
export const AI_NOTICE = "Your message and the plan are sent to our AI provider, without your name, account or report findings. Leave out addresses and phone numbers.";

/** What the assistant adds to the first reply (parts of the brief it could not use), shown once after opening. */
const firstNotes = new Map<string, string>();
export const leaveNote = (id: string, note: string) => void firstNotes.set(id, note);
export const takeNote = (id: string): string | null => firstNotes.get(id) ?? null;
