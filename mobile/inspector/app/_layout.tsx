import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
// Defines the background upload task at start-up (the OS may start the app just to run it).
import "@/lib/background";
import { AuthProvider } from "@/lib/auth";
import { SessionGate } from "@/lib/session";
import { color } from "@/lib/theme";

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="light" />
        <SessionGate>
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
