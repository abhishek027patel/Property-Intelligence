import * as Application from "expo-application";
import Constants from "expo-constants";
import { randomUUID } from "expo-crypto";
import * as Device from "expo-device";
import { Platform } from "react-native";
import type { AppUpdate } from "@pi/domain/mobile";
import { kit } from "./config";
import { KEYS, secure } from "./secure";

/** This app's version, e.g. "0.1.0" (the store version on a real build). */
export const appVersion = (): string => Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? "0.0.0";

export const platform = (): "android" | "ios" => (Platform.OS === "ios" ? "ios" : "android");

/** A random id for this installation, kept until the app is removed. Not a hardware id. */
export async function installationId(): Promise<string> {
  const existing = await secure.get(KEYS.installation);
  if (existing) return existing;
  const id = randomUUID();
  await secure.set(KEYS.installation, id);
  return id;
}

/**
 * This phone was removed from the account. The old id stays refused for good, so the next sign-in starts as a new
 * installation, and must ask for the password again: a lost phone may still be signed in in its browser.
 */
export async function forgetInstallation(): Promise<void> {
  await secure.set(KEYS.fresh, "1");
  await secure.remove(KEYS.installation);
}

/** What the API needs for a check-in (POST /v1/me/devices); the notification token is added by the caller. */
export async function checkInBody() {
  return {
    installationId: await installationId(),
    app: kit().app,
    platform: platform(),
    appVersion: appVersion(),
    name: (Device.modelName ?? (platform() === "ios" ? "iPhone" : "Android phone")).slice(0, 60),
    pushToken: null,
  };
}

export type AppConfig = { minimumVersion: string; latestVersion: string; update: AppUpdate | null; updateUrl: string | null };

/** Before sign-in: is this version still supported? Null when offline (the app then carries on). */
export async function fetchAppConfig(): Promise<AppConfig | null> {
  const { apiUrl, app } = kit();
  if (!apiUrl) return null;
  try {
    const q = new URLSearchParams({ app, platform: platform(), version: appVersion() });
    const res = await fetch(`${apiUrl}/v1/app-config?${q.toString()}`);
    return res.ok ? ((await res.json()) as AppConfig) : null;
  } catch {
    return null;
  }
}
