import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { formatDateTime } from "@pi/domain/format";
import { caseStatusLabel, outcomeLabel, stageLabel, type SupportCase } from "@pi/domain/support";
import { useResource } from "@pi/mobile-kit/api";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading } from "@pi/mobile-kit/ui";
import { useCustomerApi } from "@/lib/customer";

/** One request and its replies; staff notes marked internal never reach the customer (the API leaves them out). */
export default function CaseThread() {
  const { caseId = "" } = useLocalSearchParams<{ caseId: string }>();
  const api = useCustomerApi();
  const cases = useResource<SupportCase[]>("/v1/me/cases", null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = cases.data?.find((x) => x.id === caseId);
  if (!c && cases.loading) return <Loading label="Loading…" />;
  if (!c) return <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.md }}><Banner tone="bad">{cases.error?.message ?? "This request was not found."}</Banner></View>;

  const reply = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.replyCase(c.id, text.trim());
      setText("");
      await cases.reload();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 4 }}>
        <Text style={type.kicker}>{c.id}{c.jobId ? ` · ${c.jobId}` : ""}</Text>
        <Text style={type.title} accessibilityRole="header">{c.subject}</Text>
        <Text style={type.small}>{c.kind === "DISPUTE" && c.stage ? `Dispute · ${stageLabel[c.stage]}` : caseStatusLabel[c.status]}</Text>
      </View>
      {c.outcome && <Banner tone="ok">Decision: {outcomeLabel[c.outcome.kind]}. {c.outcome.note}</Banner>}
      {c.messages.filter((m) => !m.internal).map((m, n) => (
        <View key={n} style={{ borderLeftWidth: 2, borderColor: m.from === "staff" ? color.blue : color.line2, paddingLeft: space.md, gap: 2 }}>
          <Text style={type.small}>{m.from === "staff" ? `Property Intelligence · ${m.author}` : "You"} · {formatDateTime(m.at)}</Text>
          <Text style={[type.body, { color: color.text }]}>{m.text}</Text>
        </View>
      ))}
      {c.status !== "CLOSED" && (
        <View style={{ gap: space.sm }}>
          <TextInput accessibilityLabel="Reply" placeholder="Reply" placeholderTextColor={color.muted} value={text} onChangeText={setText} maxLength={4000} multiline style={{ minHeight: 72, borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, color: color.text, fontSize: 16, padding: space.md, textAlignVertical: "top" }} />
          {error && <Banner tone="bad">{error}</Banner>}
          <Button label="Send reply" kind="ghost" busy={busy} disabled={!text.trim()} onPress={() => void reply()} />
        </View>
      )}
    </ScrollView>
  );
}
