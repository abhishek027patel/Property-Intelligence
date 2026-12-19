import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { answerStateLabel, type AssistantAnswer, type PropertyWorkspace } from "@pi/domain/property";
import { confidenceLabel } from "@pi/domain/trust";
import { useResource } from "@pi/mobile-kit/api";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { useCustomerApi } from "@/lib/customer";
import { samplePropertyWorkspace } from "@/lib/sample";

type Answer = AssistantAnswer & { isSample?: boolean };

function AnswerCard({ a }: { a: Answer }) {
  return (
    <View style={{ borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, padding: space.md, gap: space.sm }} accessibilityLiveRegion="polite">
      {a.isSample && <SampleTag />}
      <Text style={type.kicker}>{a.question.toUpperCase()}</Text>
      <Text style={type.heading}>{a.headline}</Text>
      <Text style={type.body}>{a.body}</Text>
      <Text style={type.small}>
        {answerStateLabel[a.state]} · {confidenceLabel[a.confidence.band]}: {a.confidence.basis}
        {a.needsProfessionalReview ? " · needs professional review" : ""}
      </Text>
      {a.citations.length > 0 && (
        <View style={{ gap: 2 }}>
          <Text style={type.kicker}>FROM</Text>
          {a.citations.map((c) => <Text key={c.id} style={type.small}>• {c.label}</Text>)}
        </View>
      )}
    </View>
  );
}

/**
 * Questions about this property only (SSOT Phase 10). Answers use the property's records, show where they come
 * from and how sure they are, and say when they cannot answer. An AI answer is not a professional opinion.
 */
export default function Assistant() {
  const { propertyId = "" } = useLocalSearchParams<{ propertyId: string }>();
  const api = useCustomerApi();
  const { data: w } = useResource<PropertyWorkspace>(`/v1/properties/${encodeURIComponent(propertyId)}/workspace`, samplePropertyWorkspace, true);
  const prepared = w?.records.assistant ?? [];
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (q: string) => {
    const text = q.trim();
    if (text.length < 3) return;
    setError(null);
    if (sampleMode) {
      const known = prepared.find((p) => p.question === text);
      if (known) setAnswers((all) => [{ ...known, isSample: true }, ...all]);
      else setError("Sample mode answers only the suggested questions.");
      return;
    }
    setBusy(true);
    try {
      const a = await api.ask(propertyId, text);
      setAnswers((all) => [a, ...all]);
      setQuestion("");
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }} keyboardShouldPersistTaps="handled">
      <Text style={type.body}>Ask about this property. Answers use only its evidence, documents, costs and history, and are not a professional opinion.</Text>
      <TextInput accessibilityLabel="Your question" value={question} onChangeText={setQuestion} placeholder="e.g. What should I fix before moving in?" placeholderTextColor={color.muted} maxLength={500} multiline style={{ minHeight: 72, borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, color: color.text, fontSize: 16, padding: space.md, textAlignVertical: "top" }} />
      <Button label="Ask" busy={busy} disabled={question.trim().length < 3} onPress={() => void ask(question)} />
      {error && <Banner tone="bad">{error}</Banner>}
      {prepared.length > 0 && (
        <View style={{ gap: space.xs }}>
          <Text style={type.kicker}>SUGGESTED QUESTIONS</Text>
          {prepared.map((p) => (
            <Pressable key={p.question} accessibilityRole="button" onPress={() => { setQuestion(p.question); void ask(p.question); }} style={{ minHeight: 44, justifyContent: "center", borderWidth: 1, borderColor: color.line, paddingHorizontal: space.md }}>
              <Text style={{ color: color.blue, fontSize: 15 }}>{p.question}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {answers.map((a, n) => <AnswerCard key={`${n}-${a.question}`} a={a} />)}
    </ScrollView>
  );
}
