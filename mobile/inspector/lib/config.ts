/**
 * Build-time settings (EXPO_PUBLIC_* are inlined when the app is built; see .env.example).
 * No API address means sample mode: labelled sample jobs, no sign-in. Never real data.
 */
const clean = (v: string | undefined) => (v && v.trim() ? v.trim().replace(/\/+$/, "") : null);

export const config = {
  apiUrl: clean(process.env.EXPO_PUBLIC_API_URL),
  issuer: clean(process.env.EXPO_PUBLIC_OIDC_ISSUER),
  clientId: process.env.EXPO_PUBLIC_OIDC_CLIENT_ID?.trim() || "pi-inspector-mobile",
  /** Registered in the pi-staff realm's pi-inspector-mobile client (devops/keycloak/pi-staff-realm.json). */
  scheme: "pi-inspector",
};

export const sampleMode = config.apiUrl === null || config.issuer === null;
