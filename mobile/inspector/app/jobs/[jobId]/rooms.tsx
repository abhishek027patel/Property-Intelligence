import { useLocalSearchParams } from "expo-router";
import { ScrollView, Text, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { roomProblems } from "@pi/domain/inspection-rules";
import type { RoomDimension } from "@pi/domain/inspection";
import { addRoom, removeRoom, updateRoom } from "@/lib/draft-core";
import { useDraft } from "@/lib/drafts";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Button, Loading } from "@pi/mobile-kit/ui";

const FIELDS: { key: keyof Omit<RoomDimension, "id" | "room">; label: string }[] = [
  { key: "lengthM", label: "Length (m)" },
  { key: "widthM", label: "Width (m)" },
  { key: "heightM", label: "Height (m)" },
];

const input = { minHeight: 48, borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, color: color.text, fontSize: 16, paddingHorizontal: space.md } as const;

/** Room sizes for the report (SSOT 141.3). Optional; when entered, each must be a positive number. */
export default function Rooms() {
  const { jobId = "" } = useLocalSearchParams<{ jobId: string }>();
  const { draft, change } = useDraft(jobId);
  if (!draft) return <Loading label="Opening rooms…" />;
  const locked = draft.submittedAt !== null;
  const now = () => new Date().toISOString();
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }} keyboardShouldPersistTaps="handled">
      <Text style={type.body}>Optional. Measure the main rooms; the report shows them as recorded by the inspector.</Text>
      {draft.rooms.map((room) => {
        const problems = roomProblems(room);
        return (
          <View key={room.id} style={{ borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: space.sm }}>
            <Text style={type.kicker}>ROOM</Text>
            <TextInput accessibilityLabel="Room name" value={room.room} editable={!locked} placeholder="e.g. Primary bedroom" placeholderTextColor={color.muted} onChangeText={(v) => void change((d) => updateRoom(d, room.id, { room: v }, now()))} style={input} />
            <View style={{ flexDirection: "row", gap: space.sm }}>
              {FIELDS.map((f) => (
                <View key={f.key} style={{ flex: 1, gap: 4 }}>
                  <Text style={type.small}>{f.label}</Text>
                  <TextInput accessibilityLabel={`${f.label}, ${room.room || "room"}`} value={room[f.key]} editable={!locked} keyboardType="decimal-pad" onChangeText={(v) => void change((d) => updateRoom(d, room.id, { [f.key]: v }, now()))} style={input} />
                </View>
              ))}
            </View>
            {problems.map((p) => <Text key={p} style={[type.small, { color: color.orange }]}>• {p}</Text>)}
            {!locked && <Button label="Remove room" kind="ghost" onPress={() => void change((d) => removeRoom(d, room.id, now()))} />}
          </View>
        );
      })}
      {!locked && <Button label="Add a room" onPress={() => void change((d) => addRoom(d, `R-${randomUUID().slice(0, 8)}`, now()))} />}
    </ScrollView>
  );
}
