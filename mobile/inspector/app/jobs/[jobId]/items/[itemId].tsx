import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { AssessmentCoverage, Severity } from "@pi/domain/trust";
import { coverageLabel } from "@pi/domain/trust";
import { emptyResult, type ChecklistItem, type CapturedPhoto, type ItemResult } from "@pi/domain/inspection";
import { itemProblems, problemText } from "@pi/domain/inspection-rules";
import { severityLabel } from "@pi/domain/inspection-sync";
import { residentialChecklist } from "@pi/domain/sample-inspection";
import { useResource } from "@pi/mobile-kit/api";
import { addPhoto, patchResult, removePhoto } from "@/lib/draft-core";
import { useDraft } from "@/lib/drafts";
import { VIDEO_MAX_SECONDS } from "@pi/domain/mobile";
import { discardPhoto, recordVideo, takePhoto } from "@/lib/photos";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading } from "@pi/mobile-kit/ui";

const COVERAGES: AssessmentCoverage[] = ["ASSESSED", "LIMITED", "NOT_ACCESSIBLE", "NOT_ASSESSED"];
const SEVERITIES: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

function Choice<T extends string>({ label, options, value, names, onChange, disabled }: { label: string; options: T[]; value: T | null; names: Record<T, string>; onChange: (v: T) => void; disabled: boolean }) {
  return (
    <View style={{ gap: space.xs }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={type.kicker}>{label.toUpperCase()}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {options.map((o) => {
          const on = value === o;
          return (
            <Pressable
              key={o}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled }}
              disabled={disabled}
              onPress={() => onChange(o)}
              style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: space.md, borderWidth: 1, borderColor: on ? color.blue : color.line2, backgroundColor: on ? color.raised : "transparent" }}
            >
              <Text style={{ color: on ? color.text : color.soft, fontSize: 15, fontWeight: on ? "600" : "400" }}>{names[o]}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A text field that saves to the phone shortly after typing stops, and when it loses focus. */
function DraftText({ label, value, onSave, multiline = true, placeholder, keyboard, disabled }: { label: string; value: string; onSave: (v: string) => void; multiline?: boolean; placeholder?: string; keyboard?: "default" | "decimal-pad"; disabled: boolean }) {
  const [text, setText] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);
  useEffect(() => {
    if (value !== latest.current) {
      latest.current = value;
      setText(value);
    }
  }, [value]);
  const commit = (v: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (v !== latest.current) {
      latest.current = v;
      onSave(v);
    }
  };
  return (
    <View style={{ gap: space.xs }}>
      <Text style={type.kicker}>{label.toUpperCase()}</Text>
      <TextInput
        accessibilityLabel={label}
        value={text}
        editable={!disabled}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={color.muted}
        keyboardType={keyboard}
        onChangeText={(v) => {
          setText(v);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => commit(v), 600);
        }}
        onBlur={() => commit(text)}
        style={{ minHeight: multiline ? 88 : 48, borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, color: color.text, fontSize: 16, padding: space.md, textAlignVertical: multiline ? "top" : "center" }}
      />
    </View>
  );
}

function Photo({ photo, onRemove, disabled }: { photo: CapturedPhoto; onRemove: () => void; disabled: boolean }) {
  return (
    <View style={{ width: 104, gap: 4 }}>
      {photo.media ? (
        <View style={{ width: 104, height: 104, backgroundColor: color.raised, alignItems: "center", justifyContent: "center", gap: 2 }} accessibilityLabel={`Video, ${photo.media.durationSeconds} seconds, recorded ${photo.capturedAt.slice(11, 16)}`}>
          <Text style={type.strong}>Video</Text>
          <Text style={type.small}>{Math.floor(photo.media.durationSeconds / 60)}:{String(photo.media.durationSeconds % 60).padStart(2, "0")}</Text>
        </View>
      ) : photo.thumbnail ? (
        <Image source={{ uri: photo.thumbnail }} style={{ width: 104, height: 104, backgroundColor: color.raised }} accessibilityLabel={`Photo taken ${photo.capturedAt.slice(11, 16)}`} />
      ) : (
        <View style={{ width: 104, height: 104, backgroundColor: color.raised, alignItems: "center", justifyContent: "center" }} accessibilityLabel="Photo stored on the server">
          <Text style={type.small}>Stored</Text>
        </View>
      )}
      <Text style={[type.small, { color: photo.evidenceId ? color.green : color.muted }]}>{photo.evidenceId ? "Uploaded" : "On this phone"}</Text>
      {!disabled && <Button label="Remove" kind="ghost" onPress={onRemove} />}
    </View>
  );
}

/** One checklist item: coverage, an issue with its severity, what was observed, a measurement and photos. */
export default function ItemEditor() {
  const { jobId = "", itemId = "" } = useLocalSearchParams<{ jobId: string; itemId: string }>();
  const checklist = useResource<ChecklistItem[]>(`/v1/inspector/jobs/${encodeURIComponent(jobId)}/checklist`, residentialChecklist, true);
  const { draft, change } = useDraft(jobId);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [taking, setTaking] = useState(false);
  const item = checklist.data?.find((i) => i.id === itemId);
  if (!draft || !item) return <Loading label="Opening the item…" />;

  const r: ItemResult = draft.results[itemId] ?? emptyResult();
  const locked = draft.submittedAt !== null;
  const now = () => new Date().toISOString();
  const patch = (p: Partial<ItemResult>) => void change((d) => patchResult(d, itemId, p, now()));
  const problems = itemProblems(draft.results[itemId]);

  const shoot = async (kind: "photo" | "video") => {
    setTaking(true);
    setPhotoError(null);
    const shot = kind === "video" ? await recordVideo(itemId) : await takePhoto(itemId);
    setTaking(false);
    if (shot.ok) await change((d) => addPhoto(d, itemId, shot.photo, now()));
    else if (shot.reason !== "cancelled") setPhotoError(shot.message);
  };
  const remove = (photo: CapturedPhoto) =>
    Alert.alert(photo.media ? "Remove this video?" : "Remove this photo?", photo.evidenceId ? "It stays on the server as evidence but is no longer attached here." : "It has not been uploaded yet and will be deleted from this phone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          void change((d) => removePhoto(d, itemId, photo.id, now())).then(() => {
            if (!photo.evidenceId) discardPhoto(photo);
          }),
      },
    ]);

  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.lg }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: item.category }} />
      <View style={{ gap: 4 }}>
        <Text style={type.kicker}>{item.id}</Text>
        <Text style={type.title} accessibilityRole="header">{item.label}</Text>
        <Text style={type.body}>{item.guidance}</Text>
      </View>
      {locked && <Banner tone="ok">Submitted: this item can no longer be changed here.</Banner>}

      <Choice label="Coverage" options={COVERAGES} value={r.coverage} names={coverageLabel} onChange={(coverage) => patch({ coverage })} disabled={locked} />
      {r.coverage !== null && r.coverage !== "ASSESSED" && (
        <DraftText label="Why not fully assessed" value={r.coverageReason} onSave={(coverageReason) => patch({ coverageReason })} placeholder="e.g. Room locked; owner absent" disabled={locked} />
      )}

      <View style={{ gap: space.sm }}>
        <Text style={type.kicker}>ISSUE</Text>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Button label="No issue" kind={r.severity === null ? "primary" : "ghost"} onPress={() => patch({ severity: null })} disabled={locked} accessibilityState={{ selected: r.severity === null }} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Record an issue" kind={r.severity !== null ? "primary" : "ghost"} onPress={() => r.severity === null && patch({ severity: "MEDIUM" })} disabled={locked} accessibilityState={{ selected: r.severity !== null }} />
          </View>
        </View>
        {r.severity !== null && <Choice label="Severity" options={SEVERITIES} value={r.severity} names={severityLabel} onChange={(severity) => patch({ severity })} disabled={locked} />}
      </View>

      <DraftText label={r.severity !== null ? "What you observed (required)" : "What you observed"} value={r.observation} onSave={(observation) => patch({ observation })} disabled={locked} />
      {item.measurement && (
        <DraftText label={`${item.measurement.label} (${item.measurement.unit})`} value={r.measurement} onSave={(measurement) => patch({ measurement })} multiline={false} keyboard="decimal-pad" disabled={locked} />
      )}

      <View style={{ gap: space.sm }}>
        <Text style={type.kicker}>PHOTOS AND VIDEOS ({r.photos.length})</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {r.photos.map((p) => <Photo key={p.id} photo={p} onRemove={() => remove(p)} disabled={locked} />)}
        </View>
        {photoError && <Banner tone="bad">{photoError}</Banner>}
        {!locked && (
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <View style={{ flex: 1 }}><Button label="Take a photo" kind="ghost" busy={taking} onPress={() => void shoot("photo")} /></View>
            <View style={{ flex: 1 }}><Button label="Record a video" kind="ghost" disabled={taking} onPress={() => void shoot("video")} /></View>
          </View>
        )}
        {!locked && <Text style={type.small}>Videos: up to {VIDEO_MAX_SECONDS} seconds, with sound. Film the defect only; do not record people or conversations.</Text>}
      </View>
      {r.severity !== null && r.photos.length === 0 && (
        <DraftText label="Why there is no photo" value={r.noEvidenceReason} onSave={(noEvidenceReason) => patch({ noEvidenceReason })} placeholder="e.g. Owner did not allow photos" disabled={locked} />
      )}

      {problems.length > 0 ? (
        <View style={{ gap: 4 }}>
          {problems.map((p) => <Text key={p} style={[type.small, { color: color.orange }]}>• {problemText[p]}</Text>)}
        </View>
      ) : (
        <Text style={[type.small, { color: color.green }]}>This item is done.</Text>
      )}
    </ScrollView>
  );
}
