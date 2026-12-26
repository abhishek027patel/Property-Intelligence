/**
 * Browser settings, compiled in at build time (NEXT_PUBLIC_*). Both optional:
 * - no API_URL     → the site shows the sample property only; intake stays on this device
 * - no OIDC_ISSUER → no customer sign-in
 */
function setting(value: string | undefined): string | null {
  const v = value?.trim();
  return v ? v.replace(/\/$/, "") : null;
}

export const API_URL = setting(process.env.NEXT_PUBLIC_API_URL);
export const OIDC_ISSUER = setting(process.env.NEXT_PUBLIC_OIDC_ISSUER);
export const OIDC_CLIENT_ID = setting(process.env.NEXT_PUBLIC_OIDC_CLIENT_ID) ?? "pi-customer-web";
/** The Design Studio's address (SSOT 137). Null = no links to it. */
export const STUDIO_URL = setting(process.env.NEXT_PUBLIC_STUDIO_URL);
/** Real accounts need both: the API checks the customer's token. */
export const CUSTOMER_ACCOUNTS = API_URL !== null && OIDC_ISSUER !== null;
