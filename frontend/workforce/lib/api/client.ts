"use client";

import { ApiError, createApiClient, everyPage } from "@pi/web-auth/api";
import { CSRF_HEADERS } from "@pi/web-auth/session";
import { API_URL, OIDC_ISSUER } from "@/lib/config";
import { devActor } from "@/lib/auth/roles";

export { ApiError };

/**
 * With sign-in on, calls go to this app's server (/bff/api), which adds the token from the HttpOnly cookie.
 * Without it (development), calls go straight to the API with the acting-role headers.
 */
export const api = createApiClient({
  baseUrl: API_URL === null ? null : OIDC_ISSUER ? "/bff/api" : API_URL,
  authHeaders: async (): Promise<Record<string, string>> => {
    if (OIDC_ISSUER) return CSRF_HEADERS;
    const actor = devActor();
    return { "x-actor-role": actor.role, "x-actor-id": actor.id, "x-actor-name": actor.name };
  },
});

/** Every row of a paged staff list. */
export const apiEvery = <T,>(path: string) => everyPage<T>(api, path);

export const usingApi = API_URL !== null;
