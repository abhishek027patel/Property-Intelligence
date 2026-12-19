import { configureKit, kit } from "@pi/mobile-kit/config";

/**
 * Build-time settings (EXPO_PUBLIC_* are inlined when the app is built; see .env.example). Imported first by the
 * root layout and by the background task, so the kit is configured before anything uses it.
 * No API address means sample mode: labelled sample jobs, no sign-in, nothing sent.
 */
configureKit({
  app: "inspector",
  title: "Inspector",
  signInIntro: "Sign in with your staff account to see the inspections assigned to you.",
  // Registered in the pi-staff realm's pi-inspector-mobile client (devops/keycloak/pi-staff-realm.json).
  scheme: "pi-inspector",
  clientId: process.env.EXPO_PUBLIC_OIDC_CLIENT_ID?.trim() || "pi-inspector-mobile",
  apiUrl: process.env.EXPO_PUBLIC_API_URL ?? null,
  issuer: process.env.EXPO_PUBLIC_OIDC_ISSUER ?? null,
  requiredPermission: "inspector_app.use",
  notPermitted: "This account is not an inspector account. Ask operations to add the inspector role.",
});

export const sampleMode = kit().sampleMode;
