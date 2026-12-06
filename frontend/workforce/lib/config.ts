/** Where the customer web app runs; staff open customer-facing reports there. */
export const CUSTOMER_APP_URL = (process.env.NEXT_PUBLIC_CUSTOMER_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** Property with a full sample report in the customer app (SAMPLE DATA). */
export const SAMPLE_PROPERTY_ID = "PI-IND-2026-000184";

export function customerReportUrl(propertyId: string, section: "report" | "evidence" = "report"): string | null {
  return propertyId === SAMPLE_PROPERTY_ID ? `${CUSTOMER_APP_URL}/properties/${propertyId}/${section}` : null;
}
