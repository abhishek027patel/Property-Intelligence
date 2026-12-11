"use client";

import { ApiError, createApiClient } from "@pi/web-auth/api";
import { createCustomerApi } from "@pi/web-auth/customer";
import { API_URL } from "@/lib/config";
import { customerAuth } from "./auth";

export { ApiError };
export { errorText, type CustomerJob, type IntakeInput, type MyPrivacy, type MyProperty } from "@pi/web-auth/customer";

const api = createApiClient({
  baseUrl: API_URL,
  authHeaders: async (): Promise<Record<string, string>> => {
    const token = await customerAuth.accessToken();
    if (!token) throw new ApiError(401, "Please sign in again.", []);
    return { authorization: `Bearer ${token}` };
  },
});

/** Customer endpoints, shared with the v0 frontend (@pi/web-auth/customer). */
export const customerApi = createCustomerApi(api);
