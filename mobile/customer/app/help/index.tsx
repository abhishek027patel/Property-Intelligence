import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { formatDateTime } from "@pi/domain/format";
import { caseKindLabel, caseStatusLabel, stageLabel, type CaseKind, type SupportCase } from "@pi/domain/support";
import type { MyProperty } from "@pi/web-auth/customer";
import { useResource } from "@pi/mobile-kit/api";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { useCustomerApi } from "@/lib/customer";
import { Chip, Choices, Field } from "@/lib/form";
import { sampleProperties } from "@/lib/sample";

const KINDS: CaseKind[] = ["QUESTION", "COMPLAINT", "DISPUTE"];
/** Help and requests (SSOT 90): questions, complaints and disputes about an inspection, with the replies. */
export default function Help() {
  const api = useCustomerApi();
  const cases = useResource<SupportCase[]>(sampleMode ? null : "/v1/me/cases", null);
  const props = useResource<MyProperty[]>("/v1/me/properties", sampleProperties, true);
  const jobs = (props.data ?? []).flatMap((p) => p.jobs.map((j) => ({ id: j.id, label: `${j.id} · ${p.title}` })));
  const [kind, setKind] = useState<CaseKind>("QUESTION");
  const [jobId, setJobId] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await api.openCase({ kind, subject: subject.trim(), text: text.trim(), jobId });
      setSubject("");
      setText("");
      await cases.reload();
      router.push({ pathname: "/help/[caseId]", params: { caseId: c.id } });
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  const ready = subject.trim().length >= 3 && text.trim().length >= 10 && (kind !== "DISPUTE" || jobId !== null);

  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.lg }} keyboardShouldPersistTaps="handled">
      {sampleMode && <Banner tone="info">Sample mode: requests need the real service. Nothing is sent from this build.</Banner>}
      <View style={{ gap: space.sm }}>
        <Text style={type.heading} accessibilityRole="header">New request</Text>
        <Choices label="Type of request">
          {KINDS.map((k) => <Chip key={k} label={caseKindLabel[k]} on={k === kind} onPress={() => setKind(k)} />)}
        </Choices>
        {(kind === "DISPUTE" || jobs.length > 0) && (
          <Choices label={kind === "DISPUTE" ? "Which inspection" : "Inspection (optional)"} wrap>
            {kind !== "DISPUTE" && <Chip label="Not about one inspection" on={jobId === null} onPress={() => setJobId(null)} />}
            {jobs.map((j) => <Chip key={j.id} label={j.label} on={jobId === j.id} onPress={() => setJobId(j.id)} />)}
          </Choices>
        )}
        <Field label="Subject" value={subject} maxLength={140} onChangeText={setSubject} />
        <Field label="Details" value={text} maxLength={4000} multiline onChangeText={setText} />
        {kind === "DISPUTE" && <Text style={type.small}>We collect the evidence, ask the inspector to respond, review it, and if needed re-inspect. You will see each step here.</Text>}
        {error && <Banner tone="bad">{error}</Banner>}
        <Button label="Send" busy={busy} disabled={sampleMode || !ready} onPress={() => void send()} />
      </View>

      {!sampleMode && (
        <View style={{ gap: space.sm }}>
          <Text style={type.heading} accessibilityRole="header">Your requests</Text>
          {cases.data === null && cases.loading && <Loading label="Loading your requests…" />}
          {cases.error && <Banner tone="bad">{cases.error.message}</Banner>}
          {cases.data?.length === 0 && <Text style={type.body}>No requests yet.</Text>}
          {cases.data?.map((c) => (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/help/[caseId]", params: { caseId: c.id } })} style={({ pressed }) => ({ borderWidth: 1, borderColor: color.line, backgroundColor: pressed ? color.raised : color.surface, padding: space.md, gap: 4 })}>
              <Text style={type.kicker}>{c.id}{c.jobId ? ` · ${c.jobId}` : ""}</Text>
              <Text style={type.strong}>{c.subject}</Text>
              <Text style={type.small}>{c.kind === "DISPUTE" && c.stage ? `Dispute · ${stageLabel[c.stage]}` : caseStatusLabel[c.status]} · updated {formatDateTime(c.updatedAt)}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
