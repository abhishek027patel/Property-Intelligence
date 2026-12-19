import type { MobileApp } from "@pi/domain/mobile";
import { trimTrailingSlashes } from "./api-core";

/**
 * What differs between the mobile apps (SSOT 141): which app, its sign-in client and address scheme, and the
 * server it talks to. Each app calls configureKit once at start-up, before anything else in the kit runs.
 */
export type KitConfig = {
  app: MobileApp;
  /** Shown on the sign-in screen, e.g. "Inspector". */
  title: string;
  /** One line under the title on the sign-in screen. */
  signInIntro: string;
  /** Registered as `<scheme>://auth/callback` in the app's Keycloak client. */
  scheme: string;
  clientId: string;
  apiUrl: string | null;
  issuer: string | null;
  /** A permission the account must have (the inspector app: inspector_app.use); null for none. */
  requiredPermission: string | null;
  /** Shown when the account lacks that permission. */
  notPermitted: string;
};

let current: (KitConfig & { sampleMode: boolean }) | null = null;

const clean = (v: string | null | undefined) => (v && v.trim() ? trimTrailingSlashes(v.trim()) : null);

export function configureKit(c: KitConfig): void {
  const apiUrl = clean(c.apiUrl);
  const issuer = clean(c.issuer);
  // No server address means sample mode: labelled sample data, no sign-in, nothing sent. Never real data.
  current = { ...c, apiUrl, issuer, sampleMode: apiUrl === null || issuer === null };
}

export function kit() {
  if (!current) throw new Error("configureKit was not called (import the app's lib/config first)");
  return current;
}
