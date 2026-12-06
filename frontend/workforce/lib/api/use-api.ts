"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError, usingApi } from "@/lib/api/client";

/** Loads one API resource; `reload` after a write. Null path = do not load. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!usingApi || !path) return;
    let live = true;
    api<T>(path)
      .then(({ data: d }) => live && (setData(d), setError(null)))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not load"));
    return () => {
      live = false;
    };
  }, [path, tick]);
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
