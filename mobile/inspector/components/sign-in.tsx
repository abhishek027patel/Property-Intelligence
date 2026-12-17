import { useState } from "react";
import { Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "@/lib/auth";
import { color, space, type } from "@/lib/theme";
import { Banner, Button } from "./ui";

/** Sign-in with the staff account, in the phone's browser (passwords never pass through the app). */
export function SignIn() {
  const { signIn, notice } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }}>
      <View style={{ flex: 1, padding: space.lg, justifyContent: "center", gap: space.md }}>
        <Text style={type.kicker}>PROPERTY INTELLIGENCE</Text>
        <Text style={type.title} accessibilityRole="header">Inspector</Text>
        <Text style={type.body}>Sign in with your staff account to see the inspections assigned to you.</Text>
        {notice && <Banner tone="info">{notice}</Banner>}
        <Button
          label="Sign in"
          busy={busy}
          onPress={() => {
            setBusy(true);
            void signIn().finally(() => setBusy(false));
          }}
        />
      </View>
    </SafeAreaView>
  );
}
