import { trimTrailingSlashes } from "@pi/mobile-kit/api-core";
import { configureKit, kit } from "@pi/mobile-kit/config";

/**
 * Build-time settings (EXPO_PUBLIC_* are inlined when the app is built; see .env.example). Imported first by the
 * root layout. No API address means sample mode: the labelled sample property, no sign-in, nothing sent.
 */
configureKit({
  app: "customer",
  title: "Property Intelligence",
  signInIntro: "Sign in to see your properties, reports and Passport.",
  // Registered in the pi-customers realm's pi-customer-mobile client (devops/keycloak/pi-customers-realm.json).
  scheme: "pi-customer",
  clientId: process.env.EXPO_PUBLIC_OIDC_CLIENT_ID?.trim() || "pi-customer-mobile",
  apiUrl: process.env.EXPO_PUBLIC_API_URL ?? null,
  issuer: process.env.EXPO_PUBLIC_OIDC_ISSUER ?? null,
  requiredPermission: null,
  notPermitted: "",
});

export const sampleMode = kit().sampleMode;

/** The customer website: privacy policy, terms, and what the app does not do yet. */
export const websiteUrl = trimTrailingSlashes(process.env.EXPO_PUBLIC_WEBSITE_URL?.trim() ?? "") || null;
