import { useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { formatDate } from "@pi/domain/format";
import { recordVerificationLabel, type PropertyWorkspace } from "@pi/domain/property";
import { formatInr } from "@pi/domain/trust";
import { useResource } from "@pi/mobile-kit/api";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Loading, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { samplePropertyWorkspace } from "@/lib/sample";

/** The property's history (SSOT 12): each record says how it is known; owner-reported is never shown as verified. */
export default function Passport() {
  const { propertyId = "" } = useLocalSearchParams<{ propertyId: string }>();
  const { data: w, error, loading } = useResource<PropertyWorkspace>(`/v1/properties/${encodeURIComponent(propertyId)}/workspace`, samplePropertyWorkspace, true);
  if (!w && loading) return <Loading label="Loading the Passport…" />;
  if (!w) return <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.md }}><Banner tone="bad">{error?.message ?? "The Passport could not be loaded."}</Banner></View>;
  const events = [...w.records.passport].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.sm }}>
      {(w.isSample || sampleMode) && <SampleTag />}
      <Text style={type.body}>{w.property.title}: what has happened to this property, and how each record is known.</Text>
      {events.length === 0 && <Text style={type.body}>No records yet. The inspection report is added here when it is delivered.</Text>}
      {events.map((e) => (
        <View key={e.id} style={{ borderWidth: 1, borderColor: color.line, borderLeftWidth: 3, borderLeftColor: e.verification === "OWNER_REPORTED" ? color.orange : color.blue, backgroundColor: color.surface, padding: space.md, gap: 4 }}>
          <Text style={type.kicker}>{formatDate(e.date).toUpperCase()} · {e.kind.toUpperCase()}</Text>
          <Text style={type.strong}>{e.title}</Text>
          <Text style={type.small}>{recordVerificationLabel[e.verification]}{e.provider ? ` · ${e.provider}` : ""}</Text>
          {e.actualCost !== null && <Text style={type.small}>Actual cost {formatInr(e.actualCost)}{e.verification === "OWNER_REPORTED" ? " (owner reported)" : ""}</Text>}
          {e.warranty && <Text style={type.small}>Warranty: {e.warranty}</Text>}
          {e.documents.length > 0 && <Text style={type.small}>Documents: {e.documents.join(", ")}</Text>}
        </View>
      ))}
    </ScrollView>
  );
}
