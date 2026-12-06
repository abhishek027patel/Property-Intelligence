"use client";

import { API_URL, OIDC_ISSUER } from "@/lib/config";
import { accessToken } from "@/lib/auth/oidc";
import { devActor } from "@/lib/auth/roles";

/** Problem details (RFC 9457) from the API, as an Error the screens can show. */
export class ApiError extends Error {
  readonly status: number;
  readonly problems: string[];
  constructor(status: number, title: string, problems: string[]) {
    super(title);
    this.status = status;
    this.problems = problems;
  }
}

type Problem = { title?: string; detail?: string; errors?: { message: string }[] };

/** Calls the API with the signed-in user's token (or the development acting-role headers). */
export async function api<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<{ data: T; etag: string | null }> {
  if (!API_URL) throw new ApiError(0, "The API is not configured.", []);
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { accept: "application/json", ...init.headers };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (method === "POST" || method === "PUT") headers["idempotency-key"] ??= crypto.randomUUID();
  if (OIDC_ISSUER) {
    const token = await accessToken();
    if (!token) throw new ApiError(401, "Your session has ended. Sign in again.", []);
    headers.authorization = `Bearer ${token}`;
  } else {
    const actor = devActor();
    headers["x-actor-role"] = actor.role;
    headers["x-actor-id"] = actor.id;
    headers["x-actor-name"] = actor.name;
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  } catch {
    throw new ApiError(0, "Cannot reach the API. Check your connection.", []);
  }
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok) {
    const problem = (type.includes("json") ? ((await res.json()) as Problem) : {}) satisfies Problem;
    throw new ApiError(res.status, problem.detail ?? problem.title ?? `Request failed (${res.status})`, problem.errors?.map((e) => e.message) ?? []);
  }
  const data = (type.includes("json") ? await res.json() : await res.text()) as T;
  return { data, etag: res.headers.get("etag") };
}

export const usingApi = API_URL !== null;
