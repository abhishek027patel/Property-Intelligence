import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
// Configures the shared mobile kit; must come first.
import "@/lib/config";
// Defines the background upload task at start-up (the OS may start the app just to run it).
import { enableBackgroundSync } from "@/lib/background";
import { AuthProvider } from "@pi/mobile-kit/auth";
import type { NotificationRoute } from "@pi/mobile-kit/push";
import { SessionGate } from "@pi/mobile-kit/session";
import { color } from "@pi/mobile-kit/theme";

/** A job notification opens that job. */
const notificationRoute: NotificationRoute = (data) => {
  if (typeof data.jobId !== "string" || !data.jobId) return false;
  router.push({ pathname: "/jobs/[jobId]", params: { jobId: data.jobId } });
  return true;
};
const backgroundOn = () => enableBackgroundSync(true);
const backgroundOff = () => enableBackgroundSync(false);

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="light" />
        <SessionGate notificationRoute={notificationRoute} onReady={backgroundOn} onSignedOut={backgroundOff}>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: color.canvas },
              headerTintColor: color.text,
              headerTitleStyle: { fontWeight: "600" },
              contentStyle: { backgroundColor: color.canvas },
            }}
          >
            <Stack.Screen name="index" options={{ title: "Your inspections" }} />
            <Stack.Screen name="jobs/[jobId]/index" options={{ title: "Inspection" }} />
            <Stack.Screen name="jobs/[jobId]/inspect" options={{ title: "Record the inspection" }} />
            <Stack.Screen name="jobs/[jobId]/items/[itemId]" options={{ title: "Checklist item" }} />
            <Stack.Screen name="jobs/[jobId]/rooms" options={{ title: "Rooms" }} />
            <Stack.Screen name="settings" options={{ title: "Settings" }} />
            <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
          </Stack>
        </SessionGate>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
