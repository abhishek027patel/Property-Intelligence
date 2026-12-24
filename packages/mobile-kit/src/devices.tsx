import { useEffect, useState } from "react";
import { Alert, Text, View } from "react-native";
import { formatDateTime } from "@pi/domain/format";
import { useCall, useResource } from "./api";
import type { ApiError } from "./api-core";
import { useAuth } from "./auth";
import { forgetInstallation, installationId } from "./device";
import { color, space, type } from "./theme";
import { Banner, Button } from "./ui";

type DeviceRow = { id: string; installationId: string; app: string; platform: string; appVersion: string; name: string; notifications: boolean; status: "ACTIVE" | "REMOVED"; lastSeenAt: string };

const APP_NAMES: Record<string, string> = { inspector: "Inspector app", customer: "Property Intelligence app" };

/** The phones and tablets signed in to this account; remove a lost one (SSOT 141.5 #8). */
export function DevicesSection() {
  const auth = useAuth();
  const call = useCall();
  const devices = useResource<DeviceRow[]>("/v1/me/devices", null);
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
              if (self) {
                await forgetInstallation();
                await auth.signOut("This phone was removed from your account.");
              }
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
    <View style={{ gap: space.sm }}>
      <Text style={type.heading} accessibilityRole="header">Your phones and tablets</Text>
      {message && <Banner tone={message.tone}>{message.text}</Banner>}
      {devices.error && <Banner tone="bad">{devices.error.message}</Banner>}
      {(devices.data ?? []).filter((d) => d.status === "ACTIVE").map((d) => (
        <View key={d.id} style={{ borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: space.sm }}>
          <Text style={type.strong}>
            {d.name}
            {d.installationId === mine ? " (this phone)" : ""}
          </Text>
          <Text style={type.small}>
            {APP_NAMES[d.app] ?? d.app} {d.appVersion} · {d.platform === "ios" ? "iOS" : "Android"} · last used {formatDateTime(d.lastSeenAt)}
          </Text>
          <Button label={d.installationId === mine ? "Remove this phone" : `Remove ${d.name}`} kind="danger" onPress={() => remove(d)} />
        </View>
      ))}
    </View>
  );
}
