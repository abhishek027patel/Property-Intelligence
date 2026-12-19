// Configures the shared mobile kit; must come first.
import "@/lib/config";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "@pi/mobile-kit/auth";
import type { NotificationRoute } from "@pi/mobile-kit/push";
import { SessionGate } from "@pi/mobile-kit/session";
import { color } from "@pi/mobile-kit/theme";

/** "Inspection scheduled" and "Report ready" open that property. */
const notificationRoute: NotificationRoute = (data) => {
  if (typeof data.propertyId !== "string" || !data.propertyId) return false;
  router.push({ pathname: "/properties/[propertyId]", params: { propertyId: data.propertyId } });
  return true;
};

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="light" />
        <SessionGate notificationRoute={notificationRoute}>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: color.canvas },
              headerTintColor: color.text,
              headerTitleStyle: { fontWeight: "600" },
              contentStyle: { backgroundColor: color.canvas },
            }}
          >
            <Stack.Screen name="index" options={{ title: "My properties" }} />
            <Stack.Screen name="properties/[propertyId]/index" options={{ title: "Property report" }} />
            <Stack.Screen name="properties/[propertyId]/findings/[findingId]" options={{ title: "Finding" }} />
            <Stack.Screen name="properties/[propertyId]/passport" options={{ title: "Property Passport" }} />
            <Stack.Screen name="properties/[propertyId]/book" options={{ title: "Book an inspection" }} />
            <Stack.Screen name="properties/[propertyId]/documents" options={{ title: "Documents" }} />
            <Stack.Screen name="properties/[propertyId]/assistant" options={{ title: "Ask about this property" }} />
            <Stack.Screen name="properties/[propertyId]/quotes" options={{ title: "Vendor quotes" }} />
            <Stack.Screen name="properties/[propertyId]/decision" options={{ title: "Total cost and decision" }} />
            <Stack.Screen name="add-property" options={{ title: "Add a property" }} />
            <Stack.Screen name="compare" options={{ title: "Compare properties" }} />
            <Stack.Screen name="help/index" options={{ title: "Help and requests" }} />
            <Stack.Screen name="help/[caseId]" options={{ title: "Request" }} />
            <Stack.Screen name="settings" options={{ title: "Settings" }} />
            <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
          </Stack>
        </SessionGate>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
