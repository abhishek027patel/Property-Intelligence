"use client";

import { useCallback, useEffect, useState } from "react";
import { api, apiEvery, ApiError, usingApi } from "@/lib/api/client";

type Loaded<T> = { data: T | null; error: string | null; reload: () => void; loading: boolean };

/** Loads one API resource; `reload` after a write. Null path = do not load. */
export function useApi<T>(path: string | null): Loaded<T> {
  return useLoad<T>(path, one);
}

/** Loads every row of a paged list, so nothing waiting for staff is left on a page nobody opens. */
export function useApiList<T>(path: string | null): Loaded<T[]> {
  return useLoad<T[]>(path, every);
}

const one = async (path: string): Promise<unknown> => (await api(path)).data;
const every = (path: string): Promise<unknown> => apiEvery(path);

function useLoad<T>(path: string | null, load: (path: string) => Promise<unknown>): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!usingApi || !path) return;
    let live = true;
    load(path)
      .then((d) => live && (setData(d as T), setError(null)))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not load"));
    return () => {
      live = false;
    };
  }, [path, tick, load]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, reload, loading: usingApi && path !== null && data === null && error === null };
}

/** Runs a write and returns a message for the screen. */
export async function act(path: string, method: "POST" | "PUT", body?: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await api(path, { method, body });
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Something went wrong." };
  }
}

export { usingApi };
