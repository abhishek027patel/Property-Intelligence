import { useEffect, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { formatDateTime } from "@pi/domain/format";
import { useAuth } from "@/lib/auth";
import { useCall, useResource } from "@/lib/api";
import type { ApiError } from "@/lib/api-core";
import { sampleMode } from "@/lib/config";
import { appVersion, installationId } from "@/lib/device";
import { useMe } from "@/lib/session";
import { color, space, type } from "@/lib/theme";
import { Banner, Button, SampleTag } from "@/components/ui";

type DeviceRow = { id: string; installationId: string; app: string; platform: string; appVersion: string; name: string; notifications: boolean; status: "ACTIVE" | "REMOVED"; lastSeenAt: string };

/** Account, this phone, and the other phones signed in to the account (remove a lost one: SSOT 141.5 #8). */
export default function Settings() {
  const auth = useAuth();
  const me = useMe();
  const call = useCall();
  const devices = useResource<DeviceRow[]>(sampleMode ? null : "/v1/me/devices", null);
  const [mine, setMine] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  useEffect(() => {
    void installationId().then(setMine);
  }, []);

  const remove = (d: DeviceRow) => {
    const self = d.installationId === mine;
    Alert.alert(self ? "Remove this phone?" : `Remove ${d.name}?`, self ? "You will be signed out here." : "That phone will be signed out the next time the app opens.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          void call(`/v1/me/devices/${encodeURIComponent(d.id)}`, { method: "DELETE" })
            .then(async () => {
              if (self) await auth.signOut("This phone was removed from your account.");
              else {
                setMessage({ tone: "ok", text: `${d.name} removed.` });
                await devices.reload();
              }
            })
            .catch((e: ApiError) => setMessage({ tone: "bad", text: e.message })),
      },
    ]);
  };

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
      {message && <Banner tone={message.tone}>{message.text}</Banner>}
      {!sampleMode && (
        <>
          <Text style={type.heading} accessibilityRole="header">Your phones and tablets</Text>
          {devices.error && <Banner tone="bad">{devices.error.message}</Banner>}
          {(devices.data ?? []).filter((d) => d.status === "ACTIVE").map((d) => (
            <View key={d.id} style={{ borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: space.sm }}>
              <Text style={type.strong}>
                {d.name}
                {d.installationId === mine ? " (this phone)" : ""}
              </Text>
              <Text style={type.small}>
                {d.app === "inspector" ? "Inspector app" : "Customer app"} {d.appVersion} · {d.platform === "ios" ? "iOS" : "Android"} · last used {formatDateTime(d.lastSeenAt)}
              </Text>
              <Button label={d.installationId === mine ? "Remove this phone" : `Remove ${d.name}`} kind="danger" onPress={() => remove(d)} />
            </View>
          ))}
          <Button label="Sign out" kind="ghost" onPress={() => void auth.signOut()} />
        </>
      )}
    </ScrollView>
  );
}
