"use client";

import { ApiError, createApiClient } from "@pi/web-auth/api";
import { API_URL, OIDC_ISSUER } from "@/lib/config";
import { accessToken } from "@/lib/auth/oidc";
import { devActor } from "@/lib/auth/roles";

export { ApiError };

/** Calls the API with the signed-in user's token, or the development acting-role headers. */
export const api = createApiClient({
  baseUrl: API_URL,
  authHeaders: async (): Promise<Record<string, string>> => {
    if (OIDC_ISSUER) {
      const token = await accessToken();
      if (!token) throw new ApiError(401, "Your session has ended. Sign in again.", []);
      return { authorization: `Bearer ${token}` };
    }
    const actor = devActor();
    return { "x-actor-role": actor.role, "x-actor-id": actor.id, "x-actor-name": actor.name };
  },
});

export const usingApi = API_URL !== null;
