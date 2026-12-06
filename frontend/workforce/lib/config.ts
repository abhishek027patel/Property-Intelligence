/**
 * Browser settings, compiled in at build time (NEXT_PUBLIC_*). Each is optional:
 * - no API_URL      → sample data kept in this browser
 * - no OIDC_ISSUER  → acting-role switcher instead of sign-in (development only)
 */
function setting(value: string | undefined): string | null {
  const v = value?.trim();
  return v ? v.replace(/\/$/, "") : null;
}

export const CUSTOMER_APP_URL = setting(process.env.NEXT_PUBLIC_CUSTOMER_APP_URL) ?? "http://localhost:3000";
export const API_URL = setting(process.env.NEXT_PUBLIC_API_URL);
export const OIDC_ISSUER = setting(process.env.NEXT_PUBLIC_OIDC_ISSUER);
export const OIDC_CLIENT_ID = setting(process.env.NEXT_PUBLIC_OIDC_CLIENT_ID) ?? "pi-workforce";

export const SAMPLE_PROPERTY_ID = "PI-IND-2026-000184";

/** Link to the customer report. Only the sample property exists in the customer app until it is connected. */
export function customerReportUrl(propertyId: string, section: "report" | "evidence" = "report"): string | null {
  return propertyId === SAMPLE_PROPERTY_ID ? `${CUSTOMER_APP_URL}/properties/${propertyId}/${section}` : null;
}
