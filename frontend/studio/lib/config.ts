/**
 * Browser settings, compiled in at build time (NEXT_PUBLIC_*). Each is optional:
 * - no API_URL      → sample mode: the Studio works, but designs live in this browser tab only (clearly marked)
 * - no OIDC_ISSUER  → a development customer sent as X-Actor-* headers (the API accepts them only with AUTH_MODE=dev-header)
 */
function setting(value: string | undefined): string | null {
  const v = value?.trim();
  return v ? v.replace(/\/$/, "") : null;
}

export const API_URL = setting(process.env.NEXT_PUBLIC_API_URL);
export const OIDC_ISSUER = setting(process.env.NEXT_PUBLIC_OIDC_ISSUER);
export const usingApi = API_URL !== null;
export const SIGN_IN_ENABLED = usingApi && OIDC_ISSUER !== null;
