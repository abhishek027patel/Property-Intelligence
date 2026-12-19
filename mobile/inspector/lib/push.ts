import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";

/**
 * Job notifications (SSOT 141.5 #2): asked for once the inspector is signed in, never before. Sending needs the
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
    await Notifications.setNotificationChannelAsync("jobs", { name: "Inspection jobs", importance: Notifications.AndroidImportance.HIGH });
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

/** Tapping a job notification opens that job (also when the tap started the app). */
export function useOpenFromNotification(enabled: boolean) {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!enabled || !last) return;
    const jobId = last.notification.request.content.data?.jobId;
    if (typeof jobId === "string" && jobId) {
      router.push({ pathname: "/jobs/[jobId]", params: { jobId } });
      void Notifications.clearLastNotificationResponseAsync();
    }
  }, [enabled, last]);
}
