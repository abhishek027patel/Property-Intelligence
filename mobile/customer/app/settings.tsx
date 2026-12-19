import { useEffect, useState } from "react";
import { Alert, Linking, ScrollView, Text, TextInput, View } from "react-native";
import { formatDate } from "@pi/domain/format";
import type { MyPrivacy } from "@pi/web-auth/customer";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { useAuth } from "@pi/mobile-kit/auth";
import { appVersion } from "@pi/mobile-kit/device";
import { DevicesSection } from "@pi/mobile-kit/devices";
import { useMe } from "@pi/mobile-kit/session";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode, websiteUrl } from "@/lib/config";
import { useCustomerApi } from "@/lib/customer";

/**
 * Account deletion in the app (SSOT 141.5 #9: required by Google Play and the App Store). The request goes to the
 * same privacy flow as the website (SSOT 59): staff carry it out, erasing what can be erased and keeping only what the
 * law requires; the customer can cancel until then.
 */
function DeleteAccount() {
  const api = useCustomerApi();
  const [privacy, setPrivacy] = useState<MyPrivacy | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  useEffect(() => {
    void api.privacy().then(setPrivacy).catch((e: ApiError) => setMessage({ tone: "bad", text: e.message }));
  }, [api]);
  const request = privacy?.deletionRequest;
  const pending = request?.status === "RECEIVED";

  const ask = () =>
    Alert.alert("Delete your account?", "We erase your account and personal details. Records the law requires us to keep (such as invoices) are kept, without what is not needed. You can cancel until the request has been carried out.", [
      { text: "Keep my account", style: "cancel" },
      {
        text: "Request deletion",
        style: "destructive",
        onPress: () =>
          void api
            .requestDeletion(reason.trim())
            .then(async () => {
              setMessage({ tone: "ok", text: "Deletion requested. You can cancel it here until it has been carried out." });
              setPrivacy(await api.privacy());
            })
            .catch((e: ApiError) => setMessage({ tone: "bad", text: e.message })),
      },
    ]);
  const cancel = () =>
    void api
      .cancelDeletion()
      .then(async () => {
        setMessage({ tone: "ok", text: "Deletion cancelled. Your account stays as it is." });
        setPrivacy(await api.privacy());
      })
      .catch((e: ApiError) => setMessage({ tone: "bad", text: e.message }));

  return (
    <View style={{ gap: space.sm }}>
      <Text style={type.heading} accessibilityRole="header">Delete your account</Text>
      {message && <Banner tone={message.tone}>{message.text}</Banner>}
      {pending && request ? (
        <>
          <Text style={type.body}>Deletion requested on {formatDate(request.requestedAt)}. You can still cancel it.</Text>
          <Button label="Cancel the deletion" kind="ghost" onPress={cancel} />
        </>
      ) : (
        <>
          <TextInput accessibilityLabel="Why you are leaving (optional)" placeholder="Why you are leaving (optional)" placeholderTextColor={color.muted} value={reason} onChangeText={setReason} maxLength={500} multiline style={{ minHeight: 72, borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, color: color.text, fontSize: 16, padding: space.md, textAlignVertical: "top" }} />
          <Button label="Request account deletion" kind="danger" onPress={ask} disabled={!privacy} />
        </>
      )}
    </View>
  );
}

export default function Settings() {
  const auth = useAuth();
  const me = useMe();
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.lg }} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 4 }}>
        <Text style={type.kicker}>SIGNED IN AS</Text>
        <Text style={type.strong}>{sampleMode ? "Sample mode (no account)" : (me?.name ?? "…")}</Text>
        <Text style={type.small}>App version {appVersion()}</Text>
        {me && (
          <Text style={type.small}>
            Notifications: {me.push === "on" ? "on" : me.push === "denied" ? "off (allow them in the phone's settings)" : "not available in this build"}
          </Text>
        )}
      </View>
      {sampleMode && <SampleTag />}
      {websiteUrl && (
        <View style={{ gap: space.sm }}>
          <Button label="Privacy policy" kind="ghost" onPress={() => void Linking.openURL(`${websiteUrl}/privacy`)} />
          {!sampleMode && <Button label="Privacy settings and your data" kind="ghost" onPress={() => void Linking.openURL(`${websiteUrl}/account/privacy`)} />}
        </View>
      )}
      {!sampleMode && (
        <>
          <DevicesSection />
          <Button label="Sign out" kind="ghost" onPress={() => void auth.signOut()} />
          <DeleteAccount />
        </>
      )}
    </ScrollView>
  );
}
