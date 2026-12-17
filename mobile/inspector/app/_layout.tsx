import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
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
            <Stack.Screen name="jobs/[jobId]" options={{ title: "Inspection" }} />
            <Stack.Screen name="settings" options={{ title: "Settings" }} />
            <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
          </Stack>
        </SessionGate>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
