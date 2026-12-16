"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, createApiClient } from "@pi/web-auth/api";
import { CSRF_HEADERS } from "@pi/web-auth/session";
import { API_URL, OIDC_ISSUER, usingApi } from "@/lib/config";
import { DEV_VENDOR } from "@/lib/session";

/** Calls go to this app's server (/bff/api) when sign-in is on; in development straight to the API as the dev vendor. */
export const api = createApiClient({
  baseUrl: API_URL === null ? null : OIDC_ISSUER ? "/bff/api" : API_URL,
  authHeaders: async (): Promise<Record<string, string>> =>
    OIDC_ISSUER ? CSRF_HEADERS : { "x-actor-role": "vendor", "x-actor-id": DEV_VENDOR.id, "x-actor-name": DEV_VENDOR.name },
});

export { ApiError, usingApi };

/** Loads one API resource; `reload` after a write. `fallback` is the sample shown without an API. */
export function useApi<T>(path: string | null, fallback: T | null = null) {
  const [data, setData] = useState<T | null>(usingApi ? null : fallback);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!usingApi || !path) return;
    let live = true;
    api<T>(path)
      .then(({ data: d }) => {
        if (live) {
          setData(d);
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (live) setError({ status: e instanceof ApiError ? e.status : 0, message: e instanceof Error ? e.message : "Could not load" });
      });
    return () => {
      live = false;
    };
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, reload, loading: usingApi && path !== null && data === null && error === null };
}

export type ActResult<T> = { ok: true; data: T } | { ok: false; message: string };

/** Runs a write and returns the result or a message for the screen. */
export async function act<T = unknown>(path: string, method: "POST" | "PUT", body?: unknown): Promise<ActResult<T>> {
  if (!usingApi) return { ok: false, message: "This is sample data. Connect the portal to the API to make changes." };
  try {
    const { data } = await api<T>(path, { method, body });
    return { ok: true, data };
  } catch (e) {
    // The API's problem detail already lists every problem in plain words.
    return { ok: false, message: e instanceof ApiError ? e.message : "Something went wrong. Try again." };
  }
}

/** Uploads a file to storage through a signed slot and confirms it; returns the partner file id. */
export async function uploadFile(file: File, purpose: "credential" | "invoice" | "completion"): Promise<ActResult<{ fileId: string; fileName: string }>> {
  if (!usingApi) return { ok: false, message: "This is sample data. Connect the portal to the API to upload." };
  const allowed = ["application/pdf", "image/jpeg", "image/png"];
  if (!allowed.includes(file.type)) return { ok: false, message: "Upload a PDF, JPEG or PNG." };
  if (file.size > 20 * 1024 * 1024) return { ok: false, message: "Files can be up to 20 MB." };
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const slot = await act<{ fileId: string; uploadUrl: string }>("/v1/partner/files", "POST", { purpose, fileName: file.name.slice(0, 160), contentType: file.type, sizeBytes: file.size, sha256 });
  if (!slot.ok) return slot;
  const put = await fetch(slot.data.uploadUrl, { method: "PUT", headers: { "content-type": file.type }, body: file }).catch(() => null);
  if (!put?.ok) return { ok: false, message: "The upload did not finish. Check your connection and try again." };
  const done = await act<{ fileId: string; fileName: string }>(`/v1/partner/files/${slot.data.fileId}/complete`, "POST");
  return done;
}

/** Opens a protected file (a vendor file or a shared lead photo) in a new tab, fetched with the sign-in. */
export async function openProtected(path: string): Promise<string | null> {
  if (!usingApi) return "Files open once the portal is connected to the API.";
  const tab = window.open("", "_blank");
  try {
    const { data } = await api<Blob>(path, { as: "blob" });
    const url = URL.createObjectURL(data);
    if (tab) tab.location.href = url;
    else window.location.assign(url);
    return null;
  } catch (e) {
    tab?.close();
    return e instanceof Error ? e.message : "Could not open the file.";
  }
}
