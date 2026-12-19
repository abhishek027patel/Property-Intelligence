import { useState } from "react";
import { Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "./auth";
import { kit } from "./config";
import { color, space, type } from "./theme";
import { Banner, Button } from "./ui";

/** Sign-in in the phone's browser (passwords never pass through the app). */
export function SignIn() {
  const { signIn, notice } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }}>
      <View style={{ flex: 1, padding: space.lg, justifyContent: "center", gap: space.md }}>
        <Text style={type.kicker}>PROPERTY INTELLIGENCE</Text>
        <Text style={type.title} accessibilityRole="header">{kit().title}</Text>
        <Text style={type.body}>{kit().signInIntro}</Text>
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
