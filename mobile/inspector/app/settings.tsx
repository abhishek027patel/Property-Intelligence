import { ScrollView, Text, View } from "react-native";
import { useAuth } from "@pi/mobile-kit/auth";
import { appVersion } from "@pi/mobile-kit/device";
import { DevicesSection } from "@pi/mobile-kit/devices";
import { useMe } from "@pi/mobile-kit/session";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Button, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";

/** Account, this phone, and the other phones signed in to the account (SSOT 141.5 #8). */
export default function Settings() {
  const auth = useAuth();
  const me = useMe();
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }}>
      <View style={{ gap: 4 }}>
        <Text style={type.kicker}>SIGNED IN AS</Text>
        <Text style={type.strong}>{sampleMode ? "Sample mode (no account)" : (me?.name ?? "…")}</Text>
        <Text style={type.small}>App version {appVersion()}</Text>
        {me && (
          <Text style={type.small}>
            Job notifications: {me.push === "on" ? "on" : me.push === "denied" ? "off (allow them in the phone's settings)" : "not available in this build"}
          </Text>
        )}
      </View>
      {sampleMode && <SampleTag />}
      {!sampleMode && (
        <>
          <DevicesSection />
          <Button label="Sign out" kind="ghost" onPress={() => void auth.signOut()} />
        </>
      )}
    </ScrollView>
  );
}
