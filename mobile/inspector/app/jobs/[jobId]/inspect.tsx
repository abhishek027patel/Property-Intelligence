import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { formatDateTime } from "@pi/domain/format";
import type { ChecklistItem } from "@pi/domain/inspection";
import { checkSubmission, itemProblems, problemText } from "@pi/domain/inspection-rules";
import { takeServerCopy, waitingPhotos } from "@pi/domain/inspection-sync";
import { residentialChecklist } from "@pi/domain/sample-inspection";
import { useCall, useResource } from "@pi/mobile-kit/api";
import { sections } from "@/lib/checklist-core";
import { sampleMode } from "@/lib/config";
import { checkIn } from "@/lib/draft-core";
import { useDraft } from "@/lib/drafts";
import { fetchServerDraft, firstCopy, keepMine, submitInspection } from "@/lib/sync";
import { useAutoSync, useFieldWarnings, type SyncState } from "@/lib/sync-hooks";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading, SampleTag } from "@pi/mobile-kit/ui";

function SyncLine({ state, online, waiting, onSync, onKeepMine, onUseServer }: { state: SyncState; online: boolean; waiting: number; onSync: () => void; onKeepMine: () => void; onUseServer: () => void }) {
  if (state.phase === "sample") return <Banner tone="info">Sample mode: your work stays on this phone and is never sent.</Banner>;
  if (!online) return <Banner tone="info">Offline. Everything is saved on this phone{waiting ? `, ${waiting} photo(s) waiting` : ""}; it syncs when you reconnect.</Banner>;
  if (state.phase === "syncing") return <Text style={type.small}>Syncing…</Text>;
  const last = state.last;
  if (last && !last.ok && last.kind === "conflict") {
    return (
      <View style={{ gap: space.sm }}>
        <Banner tone="bad">Another device saved a newer copy of this inspection. Choose which one to keep.</Banner>
        <Button label="Use the server copy" kind="ghost" onPress={onUseServer} />
        <Button label="Keep this phone's copy" kind="ghost" onPress={onKeepMine} />
      </View>
    );
  }
  if (last && !last.ok) {
    return (
      <View style={{ gap: space.sm }}>
        <Banner tone="bad">{last.message}</Banner>
        <Button label="Try again" kind="ghost" onPress={onSync} />
      </View>
    );
  }
  return <Text style={type.small}>{last?.ok ? `Saved to the server${waiting ? `; ${waiting} photo(s) still uploading` : ""}.` : "Saved on this phone."}</Text>;
}

/** The inspection: check-in, every checklist item's status, rooms, sync and submit (SSOT 34, 141.3). */
export default function Inspect() {
  const { jobId = "" } = useLocalSearchParams<{ jobId: string }>();
  const call = useCall();
  const checklist = useResource<ChecklistItem[]>(`/v1/inspector/jobs/${encodeURIComponent(jobId)}/checklist`, residentialChecklist, true);
  const { draft, change } = useDraft(jobId);
  const { state, online, syncNow } = useAutoSync(jobId, draft?.updatedAt ?? null);
  const warnings = useFieldWarnings();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Before any work on this phone: another device may have begun. Offline, the next sync asks again.
  useEffect(() => {
    if (!sampleMode && online) void firstCopy(call, jobId).catch(() => undefined);
  }, [call, jobId, online]);

  if (!draft || (checklist.data === null && checklist.loading)) return <Loading label="Opening the inspection…" />;
  if (checklist.data === null) return <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.md }}><Banner tone="bad">{checklist.error?.message ?? "The checklist could not be loaded."}</Banner></View>;

  const items = checklist.data;
  const check = checkSubmission(draft, items);
  const locked = draft.submittedAt !== null;
  const waiting = waitingPhotos(draft);

  const takeServer = async () => {
    const server = await fetchServerDraft(call, jobId).catch(() => null);
    if (!server) return Alert.alert("The server copy could not be loaded", "Try again when the connection is better.");
    // Photos still on this phone are kept: the server copy only lists photos it already has.
    await change((local) => takeServerCopy(local, server));
    void syncNow();
  };

  const submit = () =>
    Alert.alert("Submit the inspection?", "After submitting you cannot change it here; quality review starts.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Submit",
        onPress: () => {
          setSubmitting(true);
          setSubmitError(null);
          void submitInspection(call, jobId)
            .then((r) => (r.ok ? router.back() : setSubmitError(r.message)))
            .finally(() => setSubmitting(false));
        },
      },
    ]);

  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }}>
      {sampleMode && <SampleTag />}
      {warnings.map((w) => <Banner key={w} tone="bad">{w}</Banner>)}
      {locked ? (
        <Banner tone="ok">Submitted {formatDateTime(draft.submittedAt ?? "")}. Quality review has it now.</Banner>
      ) : (
        <SyncLine state={state} online={online} waiting={waiting} onSync={() => void syncNow()} onKeepMine={() => void keepMine(call, jobId).then(() => syncNow(), () => Alert.alert("The server could not be reached", "Try again when the connection is better."))} onUseServer={() => void takeServer()} />
      )}

      {!locked && draft.returned && (
        <Banner tone="info">
          {[`Quality review sent this back: ${draft.returned.reason}`, ...draft.returned.changes.map((c) => `• ${c.title}: ${c.note}`), "Correct it here and submit again."].join("\n")}
        </Banner>
      )}

      {draft.checkedInAt ? (
        <Text style={type.body}>Checked in {formatDateTime(draft.checkedInAt)}</Text>
      ) : (
        <Button label="I have arrived: check in" onPress={() => void change((d) => checkIn(d, new Date().toISOString()))} disabled={locked} />
      )}

      <View style={{ gap: 2 }}>
        <Text style={type.heading} accessibilityRole="header">{check.completeCount} of {check.totalCount} items done</Text>
        <Text style={type.small}>{check.findingCount} issue(s) recorded{waiting ? ` · ${waiting} photo(s) not uploaded yet` : ""}</Text>
      </View>

      {sections(items).map((s) => (
        <View key={s.category} style={{ gap: space.xs }}>
          <Text style={type.kicker}>{s.category.toUpperCase()}</Text>
          {s.items.map((item) => {
            const problems = itemProblems(draft.results[item.id]);
            const done = problems.length === 0;
            const r = draft.results[item.id];
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`${item.label}. ${done ? "Done" : (problemText[problems[0] ?? "NO_COVERAGE"])}`}
                onPress={() => router.push({ pathname: "/jobs/[jobId]/items/[itemId]", params: { jobId, itemId: item.id } })}
                style={({ pressed }) => ({ borderWidth: 1, borderColor: done ? color.line2 : color.line, backgroundColor: pressed ? color.raised : color.surface, padding: space.md, gap: 4, flexDirection: "row", alignItems: "center" })}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={type.strong}>{item.label}</Text>
                  <Text style={[type.small, done ? { color: color.green } : null]}>
                    {done ? `Done${r?.severity ? " · issue recorded" : ""}${r?.photos.length ? ` · ${r.photos.length} photo(s)` : ""}` : problemText[problems[0] ?? "NO_COVERAGE"]}
                  </Text>
                </View>
                <Text style={{ color: color.muted, fontSize: 18 }} importantForAccessibility="no">›</Text>
              </Pressable>
            );
          })}
        </View>
      ))}

      <Button label={`Rooms and measurements (${draft.rooms.length})`} kind="ghost" onPress={() => router.push({ pathname: "/jobs/[jobId]/rooms", params: { jobId } })} />

      {!locked && (
        <View style={{ gap: space.sm }}>
          {!check.ready && <Text style={type.small}>{check.notCheckedIn ? "Check in, then finish every item to submit." : `${check.incomplete.length + check.roomIssues.length} thing(s) to finish before you can submit.`}</Text>}
          {submitError && <Banner tone="bad">{submitError}</Banner>}
          <Button label="Submit the inspection" onPress={submit} busy={submitting} disabled={!check.ready || sampleMode || !online} accessibilityHint={sampleMode ? "Not available in sample mode" : undefined} />
        </View>
      )}
    </ScrollView>
  );
}
