import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Image, ScrollView, Text, View } from "react-native";
import { formatDateTime } from "@pi/domain/format";
import type { EvidenceItem, PropertyWorkspace } from "@pi/domain/property";
import { confidenceLabel, formatInrRange, issueLabel, verificationLabel } from "@pi/domain/trust";
import { severityLabel } from "@pi/domain/inspection-sync";
import { useResource } from "@pi/mobile-kit/api";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { downloadAndShare } from "@/lib/customer";
import { useProtectedImage } from "@/lib/files";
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

/**
 * One piece of evidence. A stored photo shows its small version from the phone's cache; tap for the full file.
 * A video is downloaded only when asked and opened with the phone's own player.
 */
function EvidenceCard({ e }: { e: EvidenceItem }) {
  const photo = useProtectedImage(e.kind === "PHOTO" ? e.contentPath : undefined, "thumb");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const open = async () => {
    if (!e.contentPath) return;
    setBusy(true);
    setFailed(false);
    try {
      await downloadAndShare(e.contentPath, `${e.id}${e.kind === "VIDEO" ? ".mp4" : ".jpg"}`, e.caption, e.kind === "VIDEO" ? undefined : "image/jpeg");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: space.xs }}>
      {photo.uri && <Image source={{ uri: photo.uri }} style={{ width: "100%", aspectRatio: 4 / 3, backgroundColor: color.raised }} resizeMode="cover" accessibilityLabel={e.caption} />}
      {photo.failed && <Text style={type.small}>The photo could not be loaded. Check the connection.</Text>}
      {e.contentPath && (e.kind === "PHOTO" || e.kind === "VIDEO") && (
        <Button label={e.kind === "VIDEO" ? "Play the video" : "Open the full photo"} kind="ghost" busy={busy} onPress={() => void open()} />
      )}
      {failed && <Text style={type.small}>It could not be downloaded. Check the connection and try again.</Text>}
      <Text style={type.strong}>{e.caption}</Text>
      <Text style={type.small}>{e.kind} · {verificationLabel[e.verification]} · {formatDateTime(e.capturedAt)} · {e.capturedBy}</Text>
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
          <Text style={type.small}>{f.estimateBasis ? `${f.estimateBasis} ` : ""}An estimate, not a quote. You can ask approved vendors for quotes on the website.</Text>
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
        {f.evidence.map((e) => <EvidenceCard key={e.id} e={e} />)}
      </View>
    </ScrollView>
  );
}
