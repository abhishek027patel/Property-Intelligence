import { randomUUID } from "expo-crypto";
import Storage from "expo-sqlite/kv-store";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "./auth";
import { retryKeys } from "@pi/domain/retry-keys";
import { apiError, joinUrl, offlineError, type ApiError } from "./api-core";
import { kit } from "./config";
import { loadTokens } from "./tokens";

type Init = { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; headers?: Record<string, string> };
export type Call = <T>(path: string, init?: Init) => Promise<T>;

const keys = retryKeys(randomUUID);

/**
 * API calls with the signed-in person's token; writes carry an Idempotency-Key so a retry never repeats them.
 * A plain function (not a hook) so the background upload task can use it too.
 */
export function makeCall(getToken: () => Promise<string | null>, onUnauthorized: () => Promise<void>): Call {
  return async <T,>(path: string, init: Init = {}): Promise<T> => {
    const apiUrl = kit().apiUrl;
    if (!apiUrl) throw offlineError();
    const token = await getToken();
    // No token: either signed out, or it expired while offline (the session is kept until it can be refreshed).
    if (!token) throw (await loadTokens()) ? offlineError() : apiError(401, null);
    const method = init.method ?? "GET";
    const request = method === "GET" ? null : JSON.stringify([method, path, init.headers ?? null, init.body ?? null]);
    let res: Response;
    try {
      res = await fetch(joinUrl(apiUrl, path), {
        method,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${token}`,
          ...(init.body === undefined ? {} : { "content-type": "application/json" }),
          ...(method === "GET" ? {} : { "idempotency-key": keys.keyFor(request!) }),
          ...init.headers,
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
    } catch {
      throw offlineError();
    }
    if (request) keys.answered(request, res.status);
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (res.status === 401) await onUnauthorized();
    if (!res.ok) throw apiError(res.status, body);
    return body as T;
  };
}

export function useCall(): Call {
  const { accessToken, signOut } = useAuth();
  return useMemo(() => makeCall(accessToken, () => signOut("Your sign-in has expired. Sign in again.")), [accessToken, signOut]);
}

/**
 * Loads one resource; `sample` is used in sample mode (no API configured). With `cache`, the last good copy is kept
 * on the phone and shown when offline (jobs and checklists must open in a basement with no signal).
 */
export function useResource<T>(path: string | null, sample: T | null, cache = false) {
  const call = useCall();
  const live = !kit().sampleMode;
  const [data, setData] = useState<T | null>(live ? null : sample);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(Boolean(live && path));
  const load = useCallback(async () => {
    if (!live || !path) return;
    setLoading(true);
    const key = `cache:${path}`;
    try {
      const fresh = await call<T>(path);
      setData(fresh);
      setError(null);
      if (cache) await Storage.setItem(key, JSON.stringify(fresh));
    } catch (e) {
      const err = e as ApiError;
      const saved = cache && err.code === "offline" ? await Storage.getItem(key) : null;
      if (saved) setData(JSON.parse(saved) as T);
      setError(saved ? null : err);
    } finally {
      setLoading(false);
    }
  }, [cache, call, live, path]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, loading, reload: load };
}
