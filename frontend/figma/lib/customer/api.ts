"use client";

import { ApiError, createApiClient } from "@pi/web-auth/api";
import { createCustomerApi } from "@pi/web-auth/customer";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { CSRF_HEADERS } from "@pi/web-auth/session";

export { ApiError };
export { errorText, type CustomerJob, type IntakeInput, type MyPrivacy, type MyProperty } from "@pi/web-auth/customer";

const api = createApiClient({
  // Same-origin calls to this app's server, which adds the token from the HttpOnly cookie.
  baseUrl: CUSTOMER_ACCOUNTS ? "/bff/api" : null,
  authHeaders: async () => CSRF_HEADERS,
});

/** Customer endpoints, shared with the v0 frontend (@pi/web-auth/customer). */
export const customerApi = createCustomerApi(api);
