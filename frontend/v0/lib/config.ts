/**
 * Browser settings compiled in at build time (NEXT_PUBLIC_*). Without them the site shows the labelled sample property only.
 * Same variables as the Figma frontend; Keycloak client pi-customer-web already allows this origin (port 3001).
 */
function setting(value: string | undefined): string | null {
  const v = value?.trim()
  return v ? v.replace(/\/$/, '') : null
}

export const API_URL = setting(process.env.NEXT_PUBLIC_API_URL)
export const OIDC_ISSUER = setting(process.env.NEXT_PUBLIC_OIDC_ISSUER)
export const OIDC_CLIENT_ID = setting(process.env.NEXT_PUBLIC_OIDC_CLIENT_ID) ?? 'pi-customer-web'
/** Real accounts need both: the API checks the customer's token. */
export const CUSTOMER_ACCOUNTS = API_URL !== null && OIDC_ISSUER !== null
