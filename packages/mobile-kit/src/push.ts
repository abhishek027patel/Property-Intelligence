import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { Platform } from "react-native";

/**
 * Notifications (SSOT 141.5 #2): asked for once the person is signed in, never before. Sending needs the
 * Expo project (EAS) id and the store credentials; a build without them works the same, just without notifications.
 */
export const pushProjectId = (): string | null =>
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim() ||
  ((Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? null);

export type PushStatus = "on" | "denied" | "unavailable";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Permission, then the token the API sends to. Null with a reason when notifications cannot work on this build or phone. */
export async function registerForPush(): Promise<{ token: string | null; status: PushStatus }> {
  const projectId = pushProjectId();
  if (!projectId) return { token: null, status: "unavailable" };
  if (Platform.OS === "android") {
    // One channel for both apps' messages (the API sends to "jobs"): inspections for inspectors, updates for customers.
    await Notifications.setNotificationChannelAsync("jobs", { name: "Inspections and reports", importance: Notifications.AndroidImportance.HIGH });
  }
  const existing = await Notifications.getPermissionsAsync();
  const granted = existing.granted || (existing.canAskAgain && (await Notifications.requestPermissionsAsync()).granted);
  if (!granted) return { token: null, status: "denied" };
  try {
    return { token: (await Notifications.getExpoPushTokenAsync({ projectId })).data, status: "on" };
  } catch {
    return { token: null, status: "unavailable" };
  }
}

/**
 * What a tapped notification does, from its data: the app navigates (with its own router) and returns true, or
 * returns false to stay put. The kit never imports the router itself, so each app has exactly one.
 */
export type NotificationRoute = (data: Record<string, unknown>) => boolean;

/** Tapping a notification opens its screen (also when the tap started the app). */
export function useOpenFromNotification(enabled: boolean, route: NotificationRoute) {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!enabled || !last) return;
    if (route((last.notification.request.content.data ?? {}) as Record<string, unknown>)) {
      void Notifications.clearLastNotificationResponseAsync();
    }
  }, [enabled, last, route]);
}
