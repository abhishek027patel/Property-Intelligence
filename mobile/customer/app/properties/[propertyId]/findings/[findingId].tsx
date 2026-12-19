import { useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { formatDateTime } from "@pi/domain/format";
import type { PropertyWorkspace } from "@pi/domain/property";
import { confidenceLabel, formatInrRange, issueLabel, verificationLabel } from "@pi/domain/trust";
import { severityLabel } from "@pi/domain/inspection-sync";
import { useResource } from "@pi/mobile-kit/api";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Loading, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { samplePropertyWorkspace } from "@/lib/sample";

const REVIEW: Record<string, string> = { NOT_REQUIRED: "Not required", REQUIRED: "Recommended before deciding", COMPLETED: "Completed" };

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2, paddingVertical: space.xs }}>
      <Text style={type.kicker}>{label.toUpperCase()}</Text>
      <Text style={[type.body, { color: color.text }]}>{value}</Text>
    </View>
  );
}

/** One finding with its evidence trail: what was seen, how it is known, and where the issue stands (SSOT 8, 10). */
export default function FindingDetail() {
  const { propertyId = "", findingId = "" } = useLocalSearchParams<{ propertyId: string; findingId: string }>();
  const { data: w, error, loading } = useResource<PropertyWorkspace>(`/v1/properties/${encodeURIComponent(propertyId)}/workspace`, samplePropertyWorkspace, true);
  if (!w && loading) return <Loading label="Loading…" />;
  const f = w?.report.findings.find((x) => x.id === findingId);
  if (!w || !f) return <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.md }}><Banner tone="bad">{error?.message ?? "This finding is not in the report."}</Banner></View>;
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }}>
      {(w.isSample || sampleMode) && <SampleTag />}
      <View style={{ gap: 4 }}>
        <Text style={type.kicker}>{f.id} · {f.system.toUpperCase()} · {severityLabel[f.severity].toUpperCase()}</Text>
        <Text style={type.title} accessibilityRole="header">{f.title}</Text>
        <Text style={type.body}>{f.location}</Text>
      </View>
      <Text style={[type.body, { color: color.text }]}>{f.summary}</Text>

      <View style={{ borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md }}>
        <Row label="How this is known" value={verificationLabel[f.verification]} />
        <Row label="Where the issue stands" value={issueLabel[f.issue]} />
        <Row label="Confidence" value={`${confidenceLabel[f.confidence.band]}: ${f.confidence.basis}`} />
        <Row label="Professional review" value={REVIEW[f.professionalReview] ?? f.professionalReview} />
      </View>

      <View style={{ gap: 4 }}>
        <Text style={type.kicker}>RECOMMENDATION</Text>
        <Text style={[type.body, { color: color.text }]}>{f.recommendation}</Text>
      </View>
      {f.estimate && (
        <View style={{ gap: 4 }}>
          <Text style={type.kicker}>PLATFORM ESTIMATE</Text>
          <Text style={type.strong}>{formatInrRange(f.estimate)}</Text>
          <Text style={type.small}>{f.estimateBasis ? `${f.estimateBasis} ` : ""}An estimate, not a quote. Ask vendors for quotes on the website.</Text>
        </View>
      )}

      {f.conclusionChain.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Text style={type.heading} accessibilityRole="header">How we reached this</Text>
          {f.conclusionChain.map((step, n) => (
            <View key={n} style={{ borderLeftWidth: 2, borderColor: color.line2, paddingLeft: space.md, gap: 2 }}>
              <Text style={type.kicker}>{step.label.toUpperCase()}</Text>
              <Text style={type.body}>{step.text}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={{ gap: space.sm }}>
        <Text style={type.heading} accessibilityRole="header">Evidence ({f.evidence.length})</Text>
        {f.evidence.map((e) => (
          <View key={e.id} style={{ borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: 2 }}>
            <Text style={type.strong}>{e.caption}</Text>
            <Text style={type.small}>{e.kind} · {verificationLabel[e.verification]} · {formatDateTime(e.capturedAt)} · {e.capturedBy}</Text>
          </View>
        ))}
        <Text style={type.small}>Photos open in the report on the website; viewing them in the app comes next.</Text>
      </View>
    </ScrollView>
  );
}
