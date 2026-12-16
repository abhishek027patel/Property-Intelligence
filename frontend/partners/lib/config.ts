/**
 * Browser settings, compiled in at build time (NEXT_PUBLIC_*). Each is optional:
 * - no API_URL      → sample data, read-only (clearly marked), so the screens can be reviewed without a backend
 * - no OIDC_ISSUER  → a development vendor identity sent as X-Actor-* headers (the API accepts them only with
 *                     AUTH_MODE=dev-header)
 */
function setting(value: string | undefined): string | null {
  const v = value?.trim();
  return v ? v.replace(/\/$/, "") : null;
}

export const API_URL = setting(process.env.NEXT_PUBLIC_API_URL);
export const OIDC_ISSUER = setting(process.env.NEXT_PUBLIC_OIDC_ISSUER);
export const OIDC_CLIENT_ID = setting(process.env.NEXT_PUBLIC_OIDC_CLIENT_ID) ?? "pi-partner-web";
export const usingApi = API_URL !== null;
export const SIGN_IN_ENABLED = OIDC_ISSUER !== null;
